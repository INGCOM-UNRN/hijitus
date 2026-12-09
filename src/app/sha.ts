/** sha256 en hexadecimal de un texto (UTF-8), con `crypto.subtle` (navegador y Node). */
export async function sha256(texto: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
