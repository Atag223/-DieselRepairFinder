import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";

/**
 * Internal public-identity map export for HydroVacFinder.
 * Include public business-facing Google Places phone/address data only.
 * Manual/imported account contact details, emails, names, notes, billing,
 * claim data, exact coordinates and Google Places IDs remain private.
 * All coordinates sent
 * externally are deliberately rounded to ~0.1 degree (approx. city scale).
 *
 * The requesting HydroVacFinder server holds the existing shared secret.
 */
export const runtime = "nodejs";
function hasValidKey(key: string|null, expected: string|undefined) {
  if (!key || !expected) return false;
  const a=Buffer.from(key),b=Buffer.from(expected);
  return a.length===b.length && timingSafeEqual(a,b);
}
export async function GET(req: NextRequest) {
  if (!hasValidKey(req.headers.get("x-hvf-api-key"),process.env.HVF_INTERNAL_API_KEY)) {
    return NextResponse.json({error:"Unauthorized"},{status:401,headers:{"Cache-Control":"no-store"}});
  }
  const rows=await prisma.serviceProvider.findMany({
    where:{active:true,deletedAt:null,suspendedAt:null},
    select:{id:true,businessName:true,city:true,state:true,providerCategory:true,latitude:true,longitude:true,source:true,phone:true,formattedAddress:true,website:true},
    orderBy:{id:"asc"},
    take:10000,
  });
  const providers=rows.flatMap(p=>{
    const name=p.businessName.trim(),city=p.city.trim(),state=p.state.trim().toUpperCase();
    if (!name || !city || !/^[A-Z]{2}$/.test(state))return [];
    // Never give a false sense of verified physical shop coordinates.
    // This approximate marker is not a shop pin or a service guarantee.
    const valid=typeof p.latitude==="number"&&Number.isFinite(p.latitude)&&Math.abs(p.latitude)<=90
      &&typeof p.longitude==="number"&&Number.isFinite(p.longitude)&&Math.abs(p.longitude)<=180;
    return [{
      id:p.id,name:name.slice(0,160),city:city.slice(0,100),state,
      category:p.providerCategory,
      // Public business directory contact fields, never private account data.
      phone:p.source==="GOOGLE_PLACES"&&p.phone && /^\\+?[0-9 ()-]{7,28}$/.test(p.phone)
        ?p.phone.slice(0,30):null,
      address:p.source==="GOOGLE_PLACES"&&p.formattedAddress
        ?p.formattedAddress.slice(0,250):null,
      website:p.source==="GOOGLE_PLACES"&&p.website&&/^https?:\\/\\//i.test(p.website)
        ?p.website.slice(0,350):null,
      latitude:valid?Math.round(p.latitude!*10)/10:null,
      longitude:valid?Math.round(p.longitude!*10)/10:null,
    }];
  });
  return NextResponse.json({providers,count:providers.length,approximate:true}, {
    headers:{"Cache-Control":"private, max-age=0","X-Content-Type-Options":"nosniff"},
  });
}
