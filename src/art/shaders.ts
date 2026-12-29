// The two hands. Everything is measured in points of the banner (2000 x 667); the light between the fingers rests at (1000, 326).
export const QUAD = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p*2.-1., 0., 1.); }`;

export const TOP = `#version 300 es
precision highp float; out vec4 o;
float hash(float n){ return fract(sin(n*91.345)*47453.5453); }
float hash2(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(.06711056, .00583715)))); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); float a = fract(sin(dot(i, vec2(127.1, 311.7)))*43758.5453), b = fract(sin(dot(i + vec2(1, 0), vec2(127.1, 311.7)))*43758.5453), c = fract(sin(dot(i + vec2(0, 1), vec2(127.1, 311.7)))*43758.5453), d = fract(sin(dot(i + vec2(1, 1), vec2(127.1, 311.7)))*43758.5453); return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }
`;

export const SCENE = `${TOP}
uniform sampler2D uGold, uGoldForm, uMarble, uMarbleForm;
uniform vec2 uCenter, uTilt; uniform float uScale, uTime, uHigh, uDay, uDraw;
/** where each hand is: x, y, angle */
uniform vec3 uA, uB;
/** the light: x, y, height above the picture, strength */
uniform vec4 uLight;
const vec2 REST = vec2(1000., 326.), SIZE = vec2(980., 667.); const vec3 WARM = vec3(1., .36, .062), HOT = vec3(1., .66, .27), AIR = vec3(1., .27, .028);
/** how far apart the lines of the gold hand lie */
const float ROW = 23.6;

vec2 place(vec2 q, vec3 h, vec2 elbow){ q -= h.xy + elbow; float c = cos(h.z), s = sin(h.z); return vec2(c*q.x + s*q.y, -s*q.x + c*q.y) + elbow; }
vec4 pick(sampler2D t, vec2 p){ vec2 u = p/SIZE; return (u.y < 0. || u.y > 1. || u.x < 0. || u.x > 1.) ? vec4(0) : texture(t, u); }
/** the near parts move more than the far ones when the view tilts */
vec2 lean(sampler2D f, vec2 p){ float n = texture(f, clamp(p/SIZE, vec2(.002), vec2(.998))).a; return p + uTilt*(n - .4); }

void main(){
  vec2 px = vec2(gl_FragCoord.x, gl_FragCoord.y) - uCenter; px.y = -px.y; vec2 q = px/uScale + REST;
  vec3 light = vec3(uLight.xy, uLight.z); float r = length(q - light.xy), on = uLight.w, breath = noise(vec2(uTime*.32, 3.))*.16 + .92;
  // the dark room, and what the light does to its air
  float air = noise(q*.0052 + vec2(uTime*.018, -uTime*.011))*.6 + noise(q*.0137 - vec2(uTime*.021, 0.))*.4;
  vec3 c = on*breath*(AIR*(.052*exp(-length((q - light.xy)*vec2(.82, 1.))/330.)*(.45 + 1.1*air) + .060*exp(-r/112.)) + WARM*.30*exp(-r/30.) + HOT*.55*exp(-r/11.));

  // the gold hand is light, so it is added
  vec2 a = lean(uGoldForm, place(q, uA, vec2(-60., 140.))); vec4 g = pick(uGold, a);
  if (g.a > .002 || dot(g.rgb, g.rgb) > 1e-5) {
    vec4 f = pick(uGoldForm, a); float row = floor((a.y + 6.)/ROW), run = a.x/760. + hash(row)*2.9 - uTime*(.13 + .10*hash(row + 3.)), pulse = pow(max(0., 1. - abs(fract(run) - .5)*6.), 3.);
    float lead = uDraw*1460. - hash(row)*330. - a.x, come = smoothstep(0., 150., lead), head = smoothstep(0., 26., lead)*exp(-max(0., lead)/46.)*step(uDraw, .999);
    float lum = dot(g.rgb, vec3(.21, .72, .07)), tip = exp(-length(a - vec2(962., 322.))/150.);
    vec3 n = vec3(f.rb*2.-1., 0.); n.z = sqrt(max(0., 1.-dot(n.xy, n.xy))); vec3 P = vec3(a + uA.xy, f.a*70.), to = light - P; float d = length(to), hit = max(0., dot(n, to/d))/(1. + d*d/16000.);
    vec3 own = g.rgb*1.95*(1. + pulse*1.7*smoothstep(.02, .25, lum)) + g.rgb*HOT*(tip*1.5*on + hit*3.4*on);
    c = c*(1. - g.a*.72*come) + own*come + mix(WARM, HOT, .7)*g.a*head*smoothstep(.02, .2, lum)*5.;
  }

  // the marble hand is stone, so light falls on it
  vec2 b = lean(uMarbleForm, place(q, uB, vec2(2060., 190.)) - vec2(1020., 0.)); vec4 m = pick(uMarble, b);
  if (m.a > .002) {
    vec4 f = pick(uMarbleForm, b); vec3 n = vec3(f.rb*2.-1., 0.); float grain = noise(b*2.3)*.5 + noise(b*5.1)*.5 - .5; n.xy += grain*.10; n.z = sqrt(max(.0, 1.-dot(n.xy, n.xy)));
    vec3 P = vec3(b + vec2(1020., 0.) + uB.xy, f.a*70.), to = light - P; float d = length(to); to /= d;
    float fall = 1./(1. + d*d/15000.), hit = max(0., dot(n, to)*.86 + .14), far = smoothstep(980., 120., b.x); vec3 half_ = normalize(to + vec3(0, 0, 1));
    vec3 stone = m.rgb*(1. + grain*.13); stone = mix(stone, stone*stone*1.9, .42)*1.34; float day = uDay*mix(.40, 1.05, far);
    vec3 s = stone*day + stone*WARM*on*breath*hit*fall*5.4 + HOT*on*pow(max(0., dot(n, half_)), 34.)*fall*.55 + WARM*on*exp(-d/44.)*(.16 + stone*.9); // close to the light the stone glows through, like real marble
    c = mix(c, s, m.a*step(.0, uDay + on));
  }
  // the light itself: a small ball with a bright skin, as on the banner
  float skin = smoothstep(1.7, .2, abs(r - 7.2)), core = smoothstep(7.2, .72, r);
  c += on*(HOT*skin*3.4 + mix(HOT, vec3(1.), .35)*core*7. + WARM*smoothstep(8.2, 6.2, r)*2.6);
  float y = 1. - gl_FragCoord.y/uHigh; c *= 1. - .985*smoothstep(.43, .88, y); c *= mix(.12, 1., smoothstep(-.01, .13, y)); // calm and dark behind the words and the menu
  o = vec4(c, 1.);
}`;

export const DOWN = `${TOP}
uniform sampler2D uFrom; uniform vec2 uStep; uniform float uCut;
void main(){ vec2 u = gl_FragCoord.xy*uStep, t = uStep*.5; vec3 c = texture(uFrom, u).rgb*4.; c += texture(uFrom, u + t).rgb + texture(uFrom, u - t).rgb + texture(uFrom, u + vec2(t.x, -t.y)).rgb + texture(uFrom, u + vec2(-t.x, t.y)).rgb; c /= 8.;
  if (uCut > 0.) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(uCut*.35, uCut*1.6, l); } o = vec4(min(c, vec3(40.)), 1.); }`;
export const UP = `${TOP}
uniform sampler2D uFrom, uAdd; uniform vec2 uStep; uniform float uMix;
void main(){ vec2 u = gl_FragCoord.xy*uStep; ivec2 s = textureSize(uFrom, 0); vec2 t = 1./vec2(s); vec3 c = vec3(0); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture(uFrom, u + vec2(x, y)*t).rgb*float((2 - abs(x))*(2 - abs(y))); o = vec4(c/16.*uMix + texture(uAdd, u).rgb, 1.); }`;
export const FINAL = `${TOP}
uniform sampler2D uScene, uBloom; uniform vec2 uRes; uniform float uGlow, uFrame, uFade;
vec3 bend(vec3 l){ return mix(l, .6 + .4*(1. - exp(-(l - .6)/.4)), step(.6, l)); }
vec3 film(vec3 x){ float l = max(x.r, max(x.g, x.b)); if (l <= 0.) return vec3(0); return mix(x/l*bend(vec3(l)).r, bend(x), .72); } // the picture's own tones stay as they are, only what is brighter than the screen bends, from orange over gold to white
void main(){
  vec2 u = gl_FragCoord.xy/uRes, t = 1./vec2(textureSize(uScene, 0)); vec3 s = texture(uScene, u).rgb;
  vec3 n = (texture(uScene, u + vec2(t.x, 0)).rgb + texture(uScene, u - vec2(t.x, 0)).rgb + texture(uScene, u + vec2(0, t.y)).rgb + texture(uScene, u - vec2(0, t.y)).rgb)*.25; s = max(vec3(0), s + (s - n)*.45);
  vec3 c = film(s + texture(uBloom, u).rgb*uGlow)*uFade; c = mix(c*12.92, 1.055*pow(max(c, 1e-5), vec3(1./2.4)) - .055, step(.0031308, c));
  float g = hash2(gl_FragCoord.xy + 5.588238*mod(uFrame, 64.)) - .5; o = vec4(c + g*(1.4/255. + .010*smoothstep(.0, .25, c.r)*(1. - c.r)), 1.); // a trace of grain, so dark areas have no steps
}`;
