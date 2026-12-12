import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";

/**
 * Internal public-identity map export for HydroVacFinder.
 * Expose ONLY publicly sourced business phone/address fields from Google
 * Places imports for directory display, clearly labeled unverified.
 * Never export contact names, emails, manually submitted contacts, notes,
 * billing/claim data, Google Places IDs or unrounded coordinates.
 * Map coordinates stay rounded to ~0.1 degree (approximate city scale).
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
    select:{id:true,businessName:true,city:true,state:true,providerCategory:true,latitude:true,longitude:true,
      source:true,phone:true,formattedAddress:true},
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
      latitude:valid?Math.round(p.latitude!*10)/10:null,
      longitude:valid?Math.round(p.longitude!*10)/10:null,
      // These are publicly sourced Google Places business contacts, not
      // private lead/claim details. Do not expose manually entered contacts.
      publicPhone:p.source==="GOOGLE_PLACES" ? p.phone?.trim().slice(0,60)||null : null,
      publicAddress:p.source==="GOOGLE_PLACES" ? p.formattedAddress?.trim().slice(0,250)||null : null,
    }];
  });
  return NextResponse.json({providers,count:providers.length,approximate:true}, {
    headers:{"Cache-Control":"private, max-age=0","X-Content-Type-Options":"nosniff"},
  });
}
