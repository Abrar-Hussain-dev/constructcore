// Same rules as the server (backend/app/schemas.py), so people see the problem before they submit.
export function cleanMobile(v: string): string | null {
  const m = /^(?:\+?92|0)?(3\d{9})$/.exec(v.replace(/[\s\-()]/g, ""));
  return m ? "0" + m[1] : null;
}
export function cleanCnic(v: string): string | null {
  const m = /^(\d{5})-?(\d{7})-?(\d)$/.exec(v.trim());
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
export const isEmail = (v: string) => /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(v.trim());
export const MOBILE_HINT = "Pakistani mobile number, for example 0300 1234567.";
