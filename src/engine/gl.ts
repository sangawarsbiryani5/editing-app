import { ADJ, curveTable, identityCurve, type Adjust, type Lut } from "./adjust";
import type { Clip } from "./schema";

const I = Object.fromEntries(ADJ.map((k, i) => [k, i])) as Record<(typeof ADJ)[number], number>;
const A = (k: (typeof ADJ)[number]) => `a[${I[k]}]`;

const VERT = `#version 300 es
in vec2 p; out vec2 uv; uniform float flip;
void main(){ uv = p*.5+.5; if(flip>0.) uv.y = 1.-uv.y; gl_Position = vec4(p,0,1); }`;

const BLUR = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D tex; uniform vec2 dir; uniform float sigma;
void main(){ vec4 s=texture(tex,uv); float w=1.; float k=-.5/(sigma*sigma);
  for(int i=1;i<=24;i++){ float x=float(i); if(x>sigma*3.) break; float g=exp(k*x*x); s+=(texture(tex,uv+dir*x)+texture(tex,uv-dir*x))*g; w+=2.*g; }
  o=s/w; }`;

const MAIN = `#version 300 es
precision highp float; precision highp sampler3D;
in vec2 uv; out vec4 o;
uniform sampler2D tex, soft, curve; uniform sampler3D lut;
uniform float a[${ADJ.length}];
uniform vec2 res; uniform float time, scale, useCurve, lutAmt, lutSize, isBlur;
uniform vec4 key; uniform float keySoft, useKey;

float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float lum(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); }
vec3 rgb2hsl(vec3 c){ float M=max(c.r,max(c.g,c.b)), m=min(c.r,min(c.g,c.b)), l=(M+m)*.5, d=M-m; if(d<1e-5) return vec3(0,0,l);
  float s=l>.5?d/(2.-M-m):d/(M+m); float h=M==c.r?(c.g-c.b)/d+(c.g<c.b?6.:0.):M==c.g?(c.b-c.r)/d+2.:(c.r-c.g)/d+4.; return vec3(h/6.,s,l); }
float hk(float n,vec3 c){ float k=mod(n+c.x*12.,12.); return c.z-c.y*min(c.z,1.-c.z)*max(-1.,min(min(k-3.,9.-k),1.)); }
vec3 hsl2rgb(vec3 c){ return vec3(hk(0.,c),hk(8.,c),hk(4.,c)); }
vec4 at(vec2 u){ if(u.x<0.||u.y<0.||u.x>1.||u.y>1.) return vec4(0); vec4 c=isBlur>0.?texture(soft,u):texture(tex,u); return c.a>0.?vec4(c.rgb/c.a,c.a):c; }
vec2 cbcr(vec3 c){ return vec2(-.1687*c.r-.3313*c.g+.5*c.b, .5*c.r-.4187*c.g-.0813*c.b); }

void main(){
  vec2 u=uv; float asp=res.x/res.y;
  vec2 q=u-.5; float dn=1.+(q.x*${A("perspH")}+q.y*${A("perspV")})*.009; u=q/dn+.5;
  float px=${A("pixelate")}; if(px>0.){ float n=mix(260.,18.,sqrt(px*.01)); vec2 g=vec2(n*asp,n); u=(floor(u*g)+.5)/g; }
  float gl=${A("glitch")}*.01, vh=${A("vhs")}*.01; vec2 split=vec2(0);
  if(gl>0.){ float tk=floor(time*12.); float row=floor(uv.y*(8.+hash(vec2(tk,1.))*22.)); float on=step(1.-gl*.45,hash(vec2(row,tk)));
    u.x+=on*(hash(vec2(row,tk+3.))-.5)*.22*gl; split.x+=(.004+.012*hash(vec2(tk,7.)))*gl; }
  if(vh>0.){ float y=uv.y; u.x+=(sin(y*38.+time*5.)*.0007+(hash(vec2(floor(y*240.),floor(time*24.)))-.5)*.0022)*vh;
    float band=smoothstep(.93,1.,y+.02*sin(time*3.)); u.x+=band*(hash(vec2(floor(y*300.),floor(time*24.)))-.5)*.08*vh; split.x+=.0032*vh; }
  vec4 c=at(u); float al=c.a;
  vec2 t=1./res*max(1.,scale);
  if(useKey>0.){ vec2 k=cbcr(key.rgb); vec2 s=vec2(0); for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++) s+=cbcr(at(u+vec2(x,y)*t).rgb); s/=9.;
    float d=distance(s,k); float m=smoothstep(key.a*.5,key.a*.5+.01+keySoft*.25,d); al*=m;
    float spill=max(0.,dot(normalize(k+1e-5),cbcr(c.rgb))); vec3 kd=key.rgb-lum(key.rgb); c.rgb-=kd*spill*.9*(1.-smoothstep(.0,.6,d)); }
  if(split.x>0.){ c.r=at(u+split).r; c.b=at(u-split).b; }
  float mb=${A("motionBlur")}; if(mb>0.){ vec3 s=vec3(0); for(int i=-10;i<=10;i++) s+=at(clamp(u+vec2(float(i)*mb*.00045,0),0.,1.)).rgb; c.rgb=s/21.; }
  float dnz=${A("denoise")}*.01, sk=${A("smooth")}*.01;
  if(dnz>0.||sk>0.){ vec3 s=vec3(0); float w=0.; float sr=mix(.05,.16,max(dnz,sk));
    for(int y=-3;y<=3;y++) for(int x=-3;x<=3;x++){ vec3 n=at(u+vec2(x,y)*t*(sk>0.?1.8:1.)).rgb; vec3 df=n-c.rgb; float g=exp(-float(x*x+y*y)*.09-dot(df,df)/(2.*sr*sr)); s+=n*g; w+=g; }
    s/=w; vec2 cc=cbcr(c.rgb); float skin=smoothstep(.11,.03,abs(cc.x+.09))*smoothstep(.12,.04,abs(cc.y-.10));
    c.rgb=mix(c.rgb,s,clamp(max(dnz,sk*skin*1.1),0.,1.)); }
  float sh=${A("sharpness")}*.01; if(sh>0.){ vec3 n=(at(u+vec2(t.x,0)).rgb+at(u-vec2(t.x,0)).rgb+at(u+vec2(0,t.y)).rgb+at(u-vec2(0,t.y)).rgb)*.25; c.rgb+=(c.rgb-n)*sh*2.2; }
  float gw=${A("glow")}*.01; if(gw>0.){ vec4 b=texture(soft,u); vec3 bb=b.a>0.?b.rgb/b.a:b.rgb; c.rgb=1.-(1.-c.rgb)*(1.-bb*smoothstep(.25,.95,lum(bb))*gw); }

  vec3 r=c.rgb;
  r*=exp2(${A("exposure")}*.02);
  r+=${A("brightness")}*.0032;
  r.r+=${A("temperature")}*.0016; r.b-=${A("temperature")}*.0016; r.g-=${A("tint")}*.0014; r.rb+=${A("tint")}*.0007;
  float L=clamp(lum(r),0.,1.);
  r+=r*${A("shadows")}*.009*(1.-smoothstep(0.,.55,L)); r+=(${A("highlights")}>0.?(1.-r):r)*${A("highlights")}*.006*smoothstep(.45,1.,L);
  float ct=${A("contrast")}*.01; r=(r-.5)*(ct>0.?1.+ct*1.1:1.+ct*.75)+.5;
  L=clamp(lum(r),0.,1.);
  float ws=(1.-L)*(1.-L), wh=L*L, wm=1.-ws-wh;
  r+=(vec3(${A("shR")},${A("shG")},${A("shB")})*ws+vec3(${A("miR")},${A("miG")},${A("miB")})*wm+vec3(${A("hiR")},${A("hiG")},${A("hiB")})*wh)*.0032;
  r=clamp(r,0.,1.);
  if(useCurve>0.){ float e=.5/256., k=255./256.; r=vec3(texture(curve,vec2(r.r*k+e,.5)).r,texture(curve,vec2(r.g*k+e,.5)).g,texture(curve,vec2(r.b*k+e,.5)).b); }
  L=lum(r); float st=max(r.r,max(r.g,r.b))-min(r.r,min(r.g,r.b));
  r=mix(vec3(L),r,1.+${A("saturation")}*.01*(${A("saturation")}>0.?1.2:1.)+${A("vibrance")}*.012*(1.-st));
  r=clamp(r,0.,1.);
  bool sel=false; for(int i=${I.h0};i<${I.l7 + 1};i++) if(a[i]!=0.) sel=true;
  if(sel||${A("hue")}!=0.){ vec3 h=rgb2hsl(r); float x=h.x*8.; vec3 d=vec3(0);
    float cen[9]=float[9](0.,.085,.16,.34,.5,.61,.75,.88,1.);
    for(int i=0;i<8;i++) if(h.x>=cen[i]&&h.x<=cen[i+1]){ float f=smoothstep(0.,1.,(h.x-cen[i])/(cen[i+1]-cen[i])); int j=i==7?0:i+1;
      d=mix(vec3(a[${I.h0}+i],a[${I.s0}+i],a[${I.l0}+i]),vec3(a[${I.h0}+j],a[${I.s0}+j],a[${I.l0}+j]),f); }
    float cw=smoothstep(.02,.2,h.y); h.x=fract(h.x+d.x*.0012*cw+${A("hue")}*.005); h.y=clamp(h.y*(1.+d.y*.01),0.,1.); h.z=clamp(h.z+d.z*.0035*cw,0.,1.); r=hsl2rgb(h); }
  if(lutAmt>0.){ vec3 k=r*(lutSize-1.)/lutSize+.5/lutSize; r=mix(r,texture(lut,k).rgb,lutAmt); }
  r=mix(r,vec3(lum(r)),${A("mono")}*.01);
  r=mix(r,vec3(dot(r,vec3(.393,.769,.189)),dot(r,vec3(.349,.686,.168)),dot(r,vec3(.272,.534,.131))),${A("sepia")}*.01);
  float fd=${A("fade")}*.01; r=r*(1.-fd*.32)+fd*.17;
  if(vh>0.){ r*=1.-.12*vh*(.5+.5*sin(uv.y*res.y/max(1.,scale)*1.8)); r+=(hash(uv*res+fract(time)*71.)-.5)*.10*vh; }
  float gr=${A("grain")}; if(gr>0.){ vec2 gp=floor(uv*res/max(1.,scale)); float n=hash(gp+floor(time*24.)*17.3)+hash(gp*1.31+floor(time*24.)*9.1)-1.; r+=n*gr*.0020*(1.-.5*lum(r)); }
  float vg=${A("vignette")}*.01; if(vg>0.){ vec2 e=(uv-.5)*vec2(min(1.25,max(.8,asp)),1.)*1.15; r*=mix(1.,smoothstep(.95,.22,length(e)),vg); }
  r=clamp(r,0.,1.); al=clamp(al,0.,1.); o=vec4(r*al,al);
}`;

type Canvas = OffscreenCanvas | HTMLCanvasElement;
export type FxInput = { adjust: Adjust | null; curves?: Clip["curves"]; chroma?: Clip["chroma"]; lut?: { lut: Lut; amount: number } | null; blurPx?: number; time: number; scale: number };

/** Colour and effect pass on the GPU. One instance holds one WebGL context. */
export class Fx {
  readonly canvas: Canvas;
  private gl: WebGL2RenderingContext;
  private main: WebGLProgram;
  private blur: WebGLProgram;
  private tex: Record<string, WebGLTexture> = {};
  private fbo: [WebGLFramebuffer, WebGLTexture][] = [];
  private loc = new Map<string, WebGLUniformLocation | null>();
  private lastCurves: Clip["curves"];
  private lastLut?: Lut;
  lost = false;

  constructor() {
    this.canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(2, 2) : document.createElement("canvas");
    const gl = this.canvas.getContext("webgl2", { premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: true }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error("This browser has WebGL turned off, so colour and effects cannot run");
    this.canvas.addEventListener("webglcontextlost", () => (this.lost = true));
    this.gl = gl;
    this.main = this.program(MAIN);
    this.blur = this.program(BLUR);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    for (const n of ["src", "curve"]) this.tex[n] = this.texture(gl.TEXTURE_2D);
    this.tex.lut = this.texture(gl.TEXTURE_3D);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    for (let i = 0; i < 2; i++) this.fbo.push([gl.createFramebuffer()!, this.texture(gl.TEXTURE_2D)]);
  }

  private program(frag: string) {
    const gl = this.gl, p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error("shader: " + gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, "p");
    gl.linkProgram(p);
    return p;
  }

  private texture(target: number) {
    const gl = this.gl, t = gl.createTexture()!;
    gl.bindTexture(target, t);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(target, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, ...(target === gl.TEXTURE_3D ? [gl.TEXTURE_WRAP_R] : [])]) gl.texParameteri(target, k, gl.CLAMP_TO_EDGE);
    return t;
  }

  private u(p: WebGLProgram, name: string) {
    const k = (p === this.main ? "m" : "b") + name;
    if (!this.loc.has(k)) this.loc.set(k, this.gl.getUniformLocation(p, name));
    return this.loc.get(k)!;
  }

  private bind(unit: number, target: number, t: WebGLTexture) {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(target, t);
  }

  /** Blurs the source into fbo[1] at a reduced size, which keeps large radii cheap. */
  private blurPass(w: number, h: number, sigma: number) {
    const gl = this.gl, ds = Math.max(1, Math.min(16, sigma / 5)), bw = Math.max(1, Math.round(w / ds)), bh = Math.max(1, Math.round(h / ds));
    gl.useProgram(this.blur);
    gl.uniform1i(this.u(this.blur, "tex"), 0);
    gl.uniform1f(this.u(this.blur, "flip"), 0);
    gl.uniform1f(this.u(this.blur, "sigma"), Math.max(0.3, sigma / ds));
    gl.viewport(0, 0, bw, bh);
    for (let i = 0; i < 2; i++) {
      const [f, t] = this.fbo[i];
      this.bind(0, gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, bw, bh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      this.bind(0, gl.TEXTURE_2D, i === 0 ? this.tex.src : this.fbo[0][1]);
      gl.uniform2f(this.u(this.blur, "dir"), i === 0 ? 1 / bw : 0, i === 0 ? 0 : 1 / bh);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  apply(src: TexImageSource, w: number, h: number, o: FxInput): Canvas {
    const gl = this.gl, a = o.adjust ?? {};
    if (this.canvas.width !== w || this.canvas.height !== h) (this.canvas.width = w), (this.canvas.height = h);
    gl.disable(gl.BLEND);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    this.bind(0, gl.TEXTURE_2D, this.tex.src);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    // Blur is relative to the layer, so a small preview and a 4K export look the same.
    const sigma = ((a.blur ?? 0) / 100) ** 1.6 * Math.max(w, h) * 0.04 + (o.blurPx ?? 0);
    if (sigma > 0.05) this.blurPass(w, h, sigma);
    else if (a.glow) this.blurPass(w, h, Math.max(w, h) * 0.018);
    const p = this.main;
    gl.useProgram(p);
    gl.viewport(0, 0, w, h);
    gl.uniform1fv(this.u(p, "a"), ADJ.map((k) => a[k] ?? 0));
    gl.uniform1f(this.u(p, "flip"), 1);
    gl.uniform2f(this.u(p, "res"), w, h);
    gl.uniform1f(this.u(p, "time"), o.time % 1000);
    gl.uniform1f(this.u(p, "scale"), o.scale);
    gl.uniform1f(this.u(p, "isBlur"), sigma > 0.05 ? 1 : 0);
    ["tex", "soft", "curve", "lut"].forEach((n, i) => gl.uniform1i(this.u(p, n), i));
    this.bind(1, gl.TEXTURE_2D, sigma > 0.05 || a.glow ? this.fbo[1][1] : this.tex.src);

    const cv = o.curves, useCurve = !!cv && !(["rgb", "r", "g", "b"] as const).every((k) => identityCurve(cv[k]));
    this.bind(2, gl.TEXTURE_2D, this.tex.curve);
    if (useCurve && this.lastCurves !== cv) {
      const all = curveTable(cv!.rgb), ch = [cv!.r, cv!.g, cv!.b].map((k) => curveTable(k)), px = new Uint8Array(1024).fill(255);
      for (let i = 0; i < 256; i++) for (let k = 0; k < 3; k++) px[i * 4 + k] = Math.round(ch[k][Math.round(all[i] * 255)] * 255);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
      this.lastCurves = cv;
    }
    gl.uniform1f(this.u(p, "useCurve"), useCurve ? 1 : 0);

    this.bind(3, gl.TEXTURE_3D, this.tex.lut);
    if (o.lut && this.lastLut !== o.lut.lut) {
      const { size, data } = o.lut.lut;
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, size, size, size, 0, gl.RGBA, gl.FLOAT, data);
      this.lastLut = o.lut.lut;
    }
    gl.uniform1f(this.u(p, "lutAmt"), o.lut?.amount ?? 0);
    gl.uniform1f(this.u(p, "lutSize"), o.lut?.lut.size ?? 1);

    const k = o.chroma;
    gl.uniform1f(this.u(p, "useKey"), k ? 1 : 0);
    if (k) {
      const n = parseInt(k.color.slice(1, 7), 16);
      gl.uniform4f(this.u(p, "key"), (n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, k.tolerance);
      gl.uniform1f(this.u(p, "keySoft"), k.soft);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return this.canvas;
  }

  dispose() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
