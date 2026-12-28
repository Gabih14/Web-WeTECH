import { consumerFetch } from '../utils/consumerRequest';
import { assertWgQuote, type WgQuote, type WgQuoteRequest } from '../utils/wgQuote';
import type { WgCustomer, WgReservationView } from '../utils/wgReservation';
export type SandboxProduct={sku:string;nombre:string;disponible:number};
export type SandboxView={contrato:'WG_SANDBOX_LOCAL_V1';modo:string;puedeCobrar:false;limites:{skus:number;porSku:number;unidades:number;centavos:string;porMinuto:number;porDia:number};uso:{hoy:number;minuto:number};operacion:null|{id:string;externalId:string;iniciada:boolean;estado:string;cotizacion:WgQuote;resultado:(WgReservationView&{pedidoId:number|null})|null;verificacion:null|{at:number;data:{http:number|null;pedidoWG:number|null;estado:string|null;saldo:string|null;reservaVence:string|null}}}};
export function createWgSandboxApi(base:string){
  const url=new URL(base);if(url.origin!=='http://127.0.0.1:3000'||url.pathname!=='/'||url.username||url.password||url.search||url.hash)throw Error('Sandbox: solo NestJS local 127.0.0.1:3000');
  const call=async(path:string,body?:unknown)=>{const r=await consumerFetch(base,'/checkout-wg/lab'+path,body===undefined?{method:'GET'}:{method:'POST',body:JSON.stringify(body)});const v=await r.json();if(!r.ok)throw Object.assign(Error(typeof v.message==='string'?v.message:'Operacion sandbox no verificable'),{status:r.status});return v;};
  const view=async(path:string,body?:unknown):Promise<SandboxView>=>{const v=await call(path,body);if(v.contrato!=='WG_SANDBOX_LOCAL_V1'||v.puedeCobrar!==false)throw Error('Contrato sandbox no verificable');if(v.operacion)assertWgQuote(v.operacion.cotizacion);return v;};
  const id=(v:string)=>{if(!/^[a-f0-9-]{36}$/.test(v))throw Error('Operacion invalida');return encodeURIComponent(v);};
  return {actual:()=>view(''),catalogo:async()=>await call('/catalogo') as SandboxProduct[],cotizar:(solicitud:WgQuoteRequest,cliente:WgCustomer)=>view('/cotizar',{solicitud,cliente}),
    confirmar:(op:string)=>view('/'+id(op)+'/confirmar',{}),consultar:(op:string)=>view('/'+id(op)+'/consultar',{}),nueva:()=>view('/nueva',{})};
}
