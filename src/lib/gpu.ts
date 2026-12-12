/** The browser's graphics renderer, and whether it is software only (no graphics acceleration). */
let name: string | null = null;

export function rendererName(): string {
  if (name !== null) return name;
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    name = (gl && ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : gl ? String(gl.getParameter(gl.RENDERER)) : 'no WebGL') || 'unknown';
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    name = 'unknown';
  }
  return name;
}

/** SwiftShader (Chrome/Edge), Microsoft Basic Render Driver, llvmpipe: the browser draws everything on the processor. */
export function softwareRendering(): boolean {
  return /swiftshader|basic render|llvmpipe|softpipe|software/i.test(rendererName());
}

/** Browser name for the readout (Edge and Opera identify themselves much like Chrome). */
export function browserName(): string {
  const ua = navigator.userAgent;
  const brands = (navigator as Navigator & { userAgentData?: { brands?: { brand: string }[] } }).userAgentData?.brands?.map((b) => b.brand).join(' ') ?? '';
  if (/Edg\//.test(ua) || /Edge/.test(brands)) return 'Edge';
  if (/OPR\//.test(ua) || /Opera/.test(brands)) return 'Opera';
  if (/Firefox\//.test(ua)) return 'Firefox';
  if (/Chrome\//.test(ua)) return 'Chrome';
  if (/Safari\//.test(ua)) return 'Safari';
  return 'other';
}
