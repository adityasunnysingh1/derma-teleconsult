export const JWT_ISSUER = 'derma-api';
export const JWT_AUDIENCE = 'derma-clients';

export function maskPhone(phone: string): string {
  return `${phone.slice(0, 3)}******${phone.slice(-4)}`;
}