export type Actor = {id:string;email:string;role:'USER'|'ADMIN'}
export type EventRecord = {id:string;code:string;name:string;venue:string;category:string;startsAt:string;price:number;seats:number;imageUrl?:string;hasImageFile?:boolean}
export type Booking = {id:string;eventId:string;tickets:number;totalPrice:number;bookedAt:string;status:'confirmed'|'cancelled';event?:{name:string;startsAt:string;archived:boolean;imageUrl?:string;hasImageFile?:boolean}}
export type Page<T> = {data:T[];page:{nextOffset:number|null}}

export class ApiError extends Error {
  constructor(public status:number,public code:string,message:string) {super(message)}
}
const base = (import.meta.env.VITE_API_URL || '').replace(/\/$/,'')
const messages: Record<string,string> = {
  NETWORK:'The connection was interrupted. Check your connection.',
  INSUFFICIENT_SEATS:'Availability changed while you were booking. Review the remaining seats.',
  DATABASE_BUSY:'The service is busy. Check your booking history before trying a purchase again.',
  AUTH_RATE_LIMITED:'Too many attempts. Please wait before trying again.',
}
export const eventImageContentType = 'application/vnd.house-list.event-with-image+json'

export async function api<T>(path:string, {token,method='GET',body,signal,idempotencyKey,contentType='application/json',responseType,credentials='omit'}:{
  token?:string;method?:string;body?:unknown;signal?:AbortSignal;idempotencyKey?:string;contentType?:string;responseType?:'blob';credentials?:'omit'|'include'
} = {}): Promise<T> {
  let response:Response
  try {
    response=await fetch(base+'/api'+path,{method,signal,headers:{
      ...(token?{Authorization:'Bearer '+token}:{}),
      ...(idempotencyKey?{'Idempotency-Key':idempotencyKey}:{}),
      ...(body!==undefined?{'Content-Type':contentType}:{}),
    },body:body===undefined?undefined:JSON.stringify(body),credentials,cache:'no-store',redirect:'error'})
  } catch(error) {
    if(signal?.aborted) throw error
    throw new ApiError(0,'NETWORK',messages.NETWORK)
  }
  if(response.status===204) return undefined as T
  if(response.ok&&responseType==='blob') return await response.blob() as T
  const result=await response.json().catch(()=>null)
  if(!response.ok || !result) {
    const code=result?.error?.code ?? 'UNEXPECTED_RESPONSE'
    throw new ApiError(response.status,code,messages[code] ?? result?.error?.message ?? 'The service returned an unexpected response.')
  }
  return result as T
}
export const message = (error:unknown) => error instanceof Error ? error.message : 'Something went wrong.'
export const ambiguous = (error:unknown) => error instanceof ApiError && (error.status===0||error.status>=500||error.code==='UNEXPECTED_RESPONSE')
