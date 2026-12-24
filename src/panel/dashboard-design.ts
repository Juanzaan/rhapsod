import { FONT_FACE_CSS } from "./panel-fonts.js";
import { panelScript } from "./panel-scripts.js";

// Three weights of button: filled for the main action of a block, outlined
// for the next ones, tinted for the rest. All answer the same way: the fill
// swells up from the bottom like water. --fill and --on say what it fills
// with, so a dark block only has to change those two.
const BUTTON_CSS = `button{--tint:color-mix(in srgb,currentColor 11%,transparent)}
.go,.btn,.b,.out,.ghost,.ch,.more,.ic,.tb,.sg button,.ci{border:0;border-radius:var(--r);background:radial-gradient(ellipse 120% 100% at 50% 100%,var(--fill) 99%,transparent) 50% 100%/100% 0 no-repeat;transition:background-size .45s cubic-bezier(.2,.8,.2,1),background-color .3s ease,color .2s ease}
.go,.btn,.b,.tb.main{--fill:var(--song);--on:#14203A;background-color:var(--ink);color:#fff}
.go,.btn,.b{height:56px;padding:0 26px;font-weight:700;white-space:nowrap}
.out,.ghost,.btn.secondary,.bs{--fill:var(--ink);--on:#fff;height:44px;border:2px solid var(--ink);background-color:transparent;color:var(--ink);padding:0 16px;font-weight:600;white-space:nowrap}
.bs{height:56px;padding:0 24px}
.ch,.more{min-height:44px;padding:0 16px;font-weight:600}
.ic{flex:none;width:44px;height:44px;border-radius:22px;display:grid;place-items:center}
.ch,.more,.ic,.tb:not(.main){background-color:var(--tint)}
.ci{--fill:var(--song);--on:#14203A;background-color:var(--paper)}
.add .go,.save-bar .btn{--fill:#fff}
@media(hover:hover){:is(.go,.btn,.b,.out,.ghost,.ch,.more,.ic,.tb,.sg button,.ci):not(:disabled,.on,.ask,[aria-busy=true]):hover{background-size:100% 260%;color:var(--on)}.chev:hover{background:var(--tint)}}
button:disabled{opacity:.38;cursor:not-allowed}
[aria-busy=true]{cursor:progress}
:is(.go,.btn,.b,.out,.ghost,.ch,.more,.ic,.tb,.sg button)[aria-busy=true]{background-image:radial-gradient(ellipse 120% 100% at 50% 100%,color-mix(in srgb,currentColor 30%,transparent) 99%,transparent);animation:brim 1s ease-in-out .15s infinite alternate}
@keyframes brim{from{background-size:100% 25%}to{background-size:100% 120%}}
button.on{background-color:var(--ink);color:#fff}
.ask{background-color:var(--bad)!important;color:#fff!important}
`;

// One stylesheet for every panel page. Flat color, one typeface (Archivo,
// condensed for titles through its width axis) and one radius; the depth
// comes from the water that scripts/liquid.js paints behind the titles.
// --song is the color of whoever asked for the current song.
export const PANEL_CSS = `${FONT_FACE_CSS}
:root{--fill:var(--ink);--on:#fff;--ground:#DDE5EE;--ink:#14203A;--paper:#FFFFFF;--line:#6B7891;--quiet:#46536B;--song:#8FB8FF;--bad:#A3211B;--good:#1A6442;--r:24px;--pad:clamp(20px,3vw,44px);--display:62%}
html[data-scene=ember]{--ground:#F3DECF;--line:#8A7166;--quiet:#5B4A45}
html[data-scene=ocean]{--ground:#CBE6E3;--line:#5C7F80;--quiet:#3C5558}
html[data-scene=off]{--ground:#FFFFFF;--paper:#EEF2F7}
*{margin:0;padding:0;box-sizing:border-box;scrollbar-width:none}
*::-webkit-scrollbar{display:none}
html{color-scheme:light;background:var(--ground);scroll-behavior:smooth;-webkit-text-size-adjust:100%}
body{min-height:100vh;background:var(--ground);color:var(--ink);font:400 17px/1.4 Archivo,system-ui,sans-serif;overflow-x:hidden}
button,input,select,textarea{font:inherit;color:inherit}
button,select,input[type=checkbox]{cursor:pointer}
button,a,input,select{-webkit-tap-highlight-color:transparent}
a{color:inherit;text-underline-offset:4px}a:hover{text-decoration-thickness:3px}
[hidden]{display:none!important}
::selection{background:var(--ink);color:#fff}
:focus-visible{outline:3px solid currentColor;outline-offset:3px}
button:focus-visible{outline-color:var(--ring,var(--ink))}
input::placeholder,textarea::placeholder{color:var(--quiet);opacity:1}
h2{font-size:22px;font-weight:700;line-height:1.2}
.bad{color:var(--bad)}.good{color:var(--good)}

#sea{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;display:none}
#sea.over{display:block;z-index:50;animation:sea-gone 0s 5s forwards}
@keyframes sea-gone{to{visibility:hidden}}
#stage{position:relative;isolation:isolate;transition:filter .6s ease}
#hero{position:relative;background:var(--song)}
#tank{position:absolute;inset:0;width:100%;height:100%}
#wave{position:absolute;inset:0;width:100%;height:100%;z-index:1;pointer-events:none;display:none}
.hero-in{position:relative;z-index:2;padding:24px var(--pad) 34px}
.top{display:flex;flex-wrap:wrap;align-items:center;gap:4px 28px;margin-bottom:22px}
.nb{font-size:26px;font-weight:900;font-stretch:var(--display);text-decoration:none;line-height:1.4}
.nl{display:flex;flex-wrap:wrap;gap:0 22px}
.nk{padding:10px 0;text-decoration:none}.nk.here{text-decoration:underline;text-decoration-thickness:3px}.nk:hover{text-decoration:underline}
.nr{margin-left:auto;display:flex;flex-wrap:wrap;align-items:center;gap:4px 18px}
.status{display:inline-flex;align-items:center;gap:8px}
.dot{width:10px;height:10px;border-radius:50%;border:2px solid var(--ink)}.dot.on{background:var(--ink)}
${BUTTON_CSS}svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linejoin:round}

#morph{position:relative;padding-bottom:.1em}
.title,#ntOld{font-weight:900;font-stretch:var(--display);letter-spacing:-.012em;word-spacing:.06em;line-height:.94;text-wrap:balance;overflow-wrap:anywhere;
--fit:calc((100vw - 56px)/(var(--word,8)*.47));--fill:calc((100vw - 56px)*2.3/(var(--chars,8)*.42));font-size:max(30px,min(clamp(60px,12.5vw,184px),var(--fit),var(--fill)))}
.page .title,.page #ntOld{font-size:max(30px,min(clamp(56px,10vw,148px),var(--fit)))}
#ntOld{position:absolute;inset:0 0 auto}
.sub{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 32px;margin-top:18px;font-size:clamp(20px,2.2vw,32px);line-height:1.25;font-weight:700;font-stretch:75%}
.page .sub{font-size:clamp(18px,1.7vw,24px)}.sub>*{max-width:84ch;overflow-wrap:anywhere}

.in,.sr,.f input:not([type=checkbox]),.f select,.f textarea,.pick select{width:100%;min-width:0;height:52px;border:2px solid var(--line);border-radius:var(--r);background:var(--paper);padding:0 16px}
.f textarea{height:auto;min-height:120px;padding:14px 16px;line-height:1.4;resize:vertical}
.in:focus,.sr:focus,.f input:focus,.f select:focus,.f textarea:focus{border-color:var(--ink);outline:3px solid var(--ink);outline-offset:0}
.f select,.pick select{-webkit-appearance:none;appearance:none;padding-right:44px;background:var(--paper) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='10' fill='none' stroke='%2314203A' stroke-width='2.4'%3E%3Cpath d='M2 2l6 6 6-6'/%3E%3C/svg%3E") calc(100% - 16px) 50% no-repeat}
input[type=checkbox]{width:22px;height:22px;accent-color:var(--ink);flex:none}
.nx{display:flex;align-items:center;gap:10px;min-height:44px}
.ir{display:flex;gap:8px}.ir .in{flex:1;height:48px}.ir .ghost{height:48px}
.em{color:var(--quiet);padding:8px 0}
.more{align-self:flex-start;margin-top:10px}
.toast{position:fixed;left:50%;bottom:24px;z-index:60;width:max-content;max-width:min(560px,calc(100vw - 32px));padding:14px 22px;border-radius:var(--r);background:var(--ink);box-shadow:0 0 0 3px #fff;color:#fff;font-weight:600;white-space:pre-line;overflow-wrap:anywhere;opacity:0;visibility:hidden;transform:translate(-50%,30px) scale(.7,.5);transition:transform .45s cubic-bezier(.2,1.5,.4,1),opacity .2s ease,visibility 0s .2s;pointer-events:none}
.toast.show{opacity:1;visibility:visible;transform:translate(-50%,0);transition-delay:0s}
.toast.err{background:var(--bad)}
.foot{display:flex;flex-wrap:wrap;align-items:center;gap:8px 20px;padding:8px var(--pad) 32px}
.pick{display:flex;align-items:center;gap:10px}.pick select{width:auto;height:44px;border-color:var(--ink);background-color:transparent}

.chrow{border-radius:var(--r);padding:0 14px;transition:background-color .2s ease}
@media(hover:hover){.chrow:not(.here):hover{background-color:color-mix(in srgb,var(--paper) 55%,transparent)}.chrow:not(.here):hover .channel-move::after{content:'Traer al bot';margin-left:auto;padding-left:8px;font-size:15px;font-weight:600;white-space:nowrap}}
.channel-move[aria-busy=true]::after{content:'Moviendo…'!important;margin-left:auto;padding-left:8px;font-size:15px;font-weight:600;white-space:nowrap}
.chrow.here{background:var(--paper)}
.chhead{display:flex;align-items:center;gap:8px}
.channel-move{flex:1;min-width:0;min-height:48px;display:flex;align-items:center;gap:8px;border:0;background:transparent;text-align:left}
.channel-symbol{display:none}
.chnm{font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:4px 0}
.chct{color:var(--quiet);white-space:nowrap;font-variant-numeric:tabular-nums}
.botpill{background:var(--ink);color:#fff;border-radius:var(--r);padding:2px 10px;font-size:14px;font-weight:700}
.users{list-style:none;display:flex;flex-wrap:wrap;gap:6px;padding:0 0 12px}
.users li,.cnm{background:var(--c,#BFD0E4);color:#14203A;border-radius:12px;padding:2px 10px}
.kids{margin-left:22px}
.spacer{padding:18px 14px 4px;color:var(--quiet);font-weight:600}
.chev{width:44px;height:44px;margin-left:-12px;border:0;border-radius:50%;background:transparent;font-size:24px;line-height:1;transform:rotate(90deg);transition:transform .25s ease}
.chev.closed{transform:none}.chev.leaf{visibility:hidden}
#srvTree,#chat,#el,.dw{--sf-top:0px;--sf-bot:0px;-webkit-mask-image:linear-gradient(transparent,#000 var(--sf-top),#000 calc(100% - var(--sf-bot)),transparent);mask-image:linear-gradient(transparent,#000 var(--sf-top),#000 calc(100% - var(--sf-bot)),transparent)}
html[data-offline=true] #stage,html[data-offline=true] .server-card{filter:grayscale(.85)}
html[data-motion=paused] *{animation-play-state:paused!important;transition:none!important}
@media(max-width:640px){.top{gap:0 18px;margin-bottom:14px}.nl{order:3;width:100%;justify-content:space-between}.hero-in{padding-top:16px}.nr{gap:4px 12px;flex-wrap:nowrap;max-width:100%}.nr>*{flex:none}#chNow{display:none}}
@media(max-width:360px){.nl{justify-content:flex-start;gap:0 12px;font-size:14px}}
`;

export const CONSOLE_CSS = `
.deck{display:flex;flex-wrap:wrap;align-items:center;gap:12px 28px;margin-bottom:26px}
#hero .tb.main{--fill:#fff;--on:var(--ink)}
.tp{display:flex;align-items:center;gap:8px}
.tb{flex:0 0 52px;height:52px;border-radius:26px;display:grid;place-items:center}
.tb svg{fill:currentColor}
.tb.main{flex:0 1 196px;min-width:148px;height:64px;display:flex;align-items:center;justify-content:center;gap:12px;padding:0 14px;border-radius:32px;font-size:21px;font-weight:700;white-space:nowrap}
.tb.ask{flex:0 1 auto;padding:0 16px;font-weight:700;white-space:nowrap}
#playerCard[data-idle=true] .eq{display:none}
.eq{display:flex;align-items:flex-end;gap:3px;height:22px}
.eq i{width:6px;height:22px;border-radius:3px;background:var(--song);transform-origin:bottom;transform:scaleY(.18);transition:transform .3s ease,background .6s ease}
[data-playing=true] .eq i{animation:eq .9s ease-in-out infinite}
[data-playing=true] .eq i:nth-child(2){animation-duration:1.25s}[data-playing=true] .eq i:nth-child(3){animation-duration:.7s}[data-playing=true] .eq i:nth-child(4){animation-duration:1.05s}
@keyframes eq{0%,100%{transform:scaleY(1)}50%{transform:scaleY(.25)}}
.vg{margin-left:auto;display:flex;align-items:center;gap:12px}
.vg input{-webkit-appearance:none;appearance:none;width:180px;height:44px;background:transparent;cursor:pointer;--at:calc(var(--v,50)*1%)}
.vg input::-webkit-slider-runnable-track{height:12px;border-radius:6px;background:linear-gradient(90deg,var(--ink) var(--at),color-mix(in srgb,var(--ink) 22%,transparent) var(--at))}
.vg input::-moz-range-track{height:12px;border-radius:6px;background:linear-gradient(90deg,var(--ink) var(--at),color-mix(in srgb,var(--ink) 22%,transparent) var(--at))}
.vg input::-webkit-slider-thumb{-webkit-appearance:none;width:26px;height:26px;margin-top:-7px;border:0;border-radius:50%;background:var(--ink);transition:transform .25s cubic-bezier(.2,1.8,.4,1)}
.vg input::-moz-range-thumb{width:26px;height:26px;border:0;border-radius:50%;background:var(--ink);transition:transform .25s cubic-bezier(.2,1.8,.4,1)}
.vg input:hover::-webkit-slider-thumb{transform:scale(1.15)}.vg input:active::-webkit-slider-thumb{transform:scale(1.3,.9)}
.vg input:hover::-moz-range-thumb{transform:scale(1.15)}.vg input:active::-moz-range-thumb{transform:scale(1.3,.9)}
#mute[aria-pressed=true] .waves{display:none}#mute[aria-pressed=false] .cross{display:none}
.vv{width:48px;font-variant-numeric:tabular-nums}
.words{display:flex;gap:8px}

#noche{--fill:#fff;--on:#14203A;--ring:#fff;position:relative;background:#14203A;color:#fff;padding:24px var(--pad) 26px;overflow:hidden}
.night-head{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 24px;margin-bottom:8px}
#strip{overflow-x:auto;overflow-y:hidden;padding:4px 0 6px}
.strip{display:flex;gap:4px;min-width:min-content}
.now{flex:var(--d,210) 1 220px;min-width:220px;display:flex;flex-direction:column;gap:8px}
.ql{display:contents;list-style:none}
.qi{flex:var(--d,210) 1 176px;min-width:176px;display:flex;flex-direction:column;gap:8px;overflow:hidden}
.now .at{font-weight:700}.at{font-variant-numeric:tabular-nums}
.blk{height:196px;border-radius:var(--r);background:var(--c,#BFD0E4);color:#14203A;padding:18px;display:flex;flex-direction:column;transition:background .6s ease}
.now .blk{background:var(--song)}
.qi[draggable=true] .blk{cursor:grab}.qi.lifted{opacity:.45}.qi.over .blk{outline:3px solid #fff;outline-offset:-6px}
.blk strong{font-size:20px;line-height:1.15;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;overflow:hidden}
.blk strong+span{margin-top:auto;padding-top:8px}.blk span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
.qa{display:flex;gap:6px}
.sk{position:relative;height:44px;cursor:pointer}
.sk::before{content:'';position:absolute;left:0;right:0;top:18px;height:8px;border-radius:4px;background:#5A6784}
.skf{position:absolute;left:0;top:18px;height:8px;border-radius:4px;background:#fff;width:0;min-width:9px}
.skf::after{content:'';position:absolute;right:-9px;top:-5px;width:18px;height:18px;border-radius:50%;background:#fff}
.sk.live .skf::after,.sk[aria-disabled=true] .skf::after{display:none}.sk[aria-disabled=true]{cursor:default}
.sk-tip{position:absolute;bottom:32px;transform:translateX(-50%);padding:2px 10px;border-radius:12px;background:#fff;color:#14203A;font-weight:700;font-variant-numeric:tabular-nums;opacity:0;pointer-events:none}
.sk:hover .sk-tip:not(:empty){opacity:1}
#qe{flex:1 1 220px;min-width:200px;height:196px;margin-top:32px;border:2px dashed #8F9BB5;border-radius:var(--r);padding:18px;color:#fff;align-items:center}
.queue-footer{display:flex;flex-wrap:wrap;gap:8px}
.add{display:flex;flex-wrap:wrap;align-items:center;gap:12px 20px;margin-top:10px}
.add .in{flex:1 1 280px;height:56px;border-color:#fff;background:#fff;color:#14203A;font-size:19px}
.add .in::placeholder{color:#46536B}.add .in:focus{outline-color:var(--song)}
.add .go{background-color:var(--song);color:#14203A}.add input[type=checkbox]{accent-color:var(--song)}

.band{padding:28px var(--pad) 0}
.band .ct,.g .ct{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:4px 16px;margin-bottom:10px}
.notice-list,.lines{list-style:none}
.notice{display:grid;grid-template-columns:minmax(76px,auto) 1fr auto;gap:4px 18px;align-items:start;padding:14px 18px;border-radius:var(--r);background:var(--paper);margin-bottom:6px}
.sev{font-weight:700}.sev-critical,.sev-error{color:var(--bad)}.notice.ignored{background:transparent;color:var(--quiet)}
.notice-title{font-weight:700}.notice-meta{color:var(--quiet)}
.dw{max-height:420px;overflow:auto;padding:22px;border-radius:var(--r);background:var(--paper);font:400 16px/1.5 Archivo,system-ui,sans-serif;font-variant-numeric:tabular-nums;white-space:pre-wrap;overflow-wrap:anywhere}
.again{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:48px}.again span{min-width:0}
.g{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:40px 56px;padding:40px var(--pad) 28px}
.g>*{min-width:0}.server-card,.chat-card{display:flex;flex-direction:column}
@media(min-width:1130px){.server-card{grid-row:span 2}}
#srvTree{max-height:560px;overflow-y:auto}#srvTree .kids{margin-left:14px}
.tree-hint{margin-bottom:10px}
.lines{display:flex;flex-direction:column;gap:8px}
#chat{max-height:300px;overflow-y:auto}#chat li,#el li{overflow-wrap:anywhere}#el{max-height:220px;overflow-y:auto}
.lines .qn{color:var(--quiet);font-variant-numeric:tabular-nums;margin-right:8px}
.cnm,.cmB{font-weight:700;margin-right:8px}.cmt{white-space:pre-wrap}
.chat-card .ir{margin-top:auto;padding-top:14px}.cat{font-weight:700;margin-right:8px}
.sound{display:grid;grid-template-columns:82px 1fr;gap:12px 6px;align-items:center}
.sg{justify-self:start;display:flex;gap:2px;padding:3px;border:2px solid var(--ink);border-radius:var(--r)}
.sg button{height:40px;border-radius:20px;padding:0 16px}
.lib{display:flex;flex-wrap:wrap;gap:8px;margin-top:18px}.chip{margin-right:16px;font-weight:600}.system-card .ch{margin-top:14px}
.facts{display:grid;grid-template-columns:auto 1fr;gap:6px 20px}.facts dd{font-weight:700;font-variant-numeric:tabular-nums}
@media(max-width:640px){.deck{gap:8px 16px;margin-bottom:18px}.tp{width:100%}.tb.main{flex:1 1 auto}.vg{margin-left:0;width:100%}.vg input{flex:1;width:auto;min-width:0}.add .go{width:100%}.notice{grid-template-columns:1fr auto}.notice>div{grid-column:1/-1;grid-row:2}}
@media(max-width:400px){.tp{gap:4px}.tb{flex-basis:46px;height:46px}.tb.main{min-width:0;padding:0 10px}.tp:has(.ask) :is(.eq,.tb:first-child){display:none}}
@media(max-width:360px){.tb.main{font-size:18px}.vg{gap:8px}.sound{grid-template-columns:1fr;gap:6px}.sound>:nth-child(even){margin-bottom:10px}}
`;

export const PAGE_CSS = `
.mn{padding:36px var(--pad) 28px;overflow-x:clip}
.field-label{display:block;font-weight:600;margin-bottom:6px}
.command-count{font-weight:400;margin-left:8px}
.cd h2{font-size:clamp(34px,4vw,52px);font-weight:900;font-stretch:var(--display);line-height:1;margin-bottom:18px}
.settings-grid,.command-grid{display:grid;gap:52px}
.fields{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr));gap:24px 32px;align-items:start}
.f{min-width:0}.f label:not(.nx){display:block;font-weight:600;margin-bottom:6px}
.fl span{display:block}.fk{display:block;font:400 15px/1.4 Archivo,system-ui,sans-serif;color:var(--quiet);overflow-wrap:anywhere}
.h{color:var(--quiet);margin-top:6px}.h.ro{min-height:52px;padding:12px 16px;border:2px dashed var(--line);border-radius:var(--r);color:var(--ink);overflow-wrap:anywhere;margin:0}
.f.dirty input,.f.dirty select{border-color:var(--ink);background-color:var(--song)}
.save-bar{--fill:#fff;--on:#14203A;--ring:#fff;position:sticky;bottom:16px;z-index:5;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 20px;padding:12px 12px 12px 24px;border-radius:36px;background:var(--ink);color:#fff}
.save-bar .btn{background-color:var(--song);color:#14203A}.save-bar.saved:not(.dirty) button:not(#restartNow),.save-bar:not(.saved) #restartNow{display:none}.save-bar:not(.dirty):not(.saved){display:none}
.save-bar span{flex:1 1 240px}
body:has(.save-bar:is(.dirty,.saved)) .toast{bottom:112px}
.finder{margin-bottom:44px}.finder .sr{max-width:760px}.groups{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.cis{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,290px),1fr));gap:6px}
.ci{display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-height:112px;padding:18px;text-align:left;cursor:copy}
.cn{font-size:24px;font-weight:800;font-stretch:75%;line-height:1.15;overflow-wrap:anywhere}
.ca,.cg{color:var(--quiet)}.ci:hover .ca,.ci:hover .cg{color:inherit}.cd2{margin-top:auto;padding-top:8px}
mark{background:var(--song);color:#14203A;border-radius:6px}.ci:hover mark{background:#fff}
.server-layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(240px,340px);gap:32px 56px;align-items:start}
.toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:22px}.toolbar .sr{flex:1 1 240px}
#tree .users{margin-left:40px}.tree-hint{margin-bottom:14px}.server-side p{margin:14px 0}
.people{list-style:none;max-height:520px;overflow-y:auto;margin:12px -10px 0}
.person{width:100%;min-height:44px;display:flex;align-items:center;justify-content:space-between;gap:12px;border:0;border-radius:var(--r);background:transparent;padding:0 10px;text-align:left}
.person span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.person .who{flex:none;max-width:60%;background:var(--c,#BFD0E4);color:#14203A;border-radius:12px;padding:2px 10px}.person .at{color:var(--quiet)}
@media(hover:hover){.person:hover{background:color-mix(in srgb,var(--paper) 55%,transparent)}}
.count b{font-variant-numeric:tabular-nums}.counts{display:flex;flex-wrap:wrap;gap:0 24px}
.w{display:grid;grid-template-columns:200px minmax(0,680px);gap:32px clamp(32px,6vw,96px);align-items:start}
.p{list-style:none;display:grid;gap:2px}
.s{display:flex;align-items:center;gap:12px;min-height:44px;color:var(--quiet)}
.s::before{content:'';flex:none;width:14px;height:14px;border:2px solid var(--line);border-radius:50%;transition:background .4s ease}
.s.d::before,.s.c::before{background:var(--ink);border-color:var(--ink)}.s.c{color:var(--ink);font-weight:700}
.s button{min-height:44px;border:0;background:transparent;color:var(--ink);text-decoration:underline;text-decoration-color:transparent;text-underline-offset:4px;transition:text-decoration-color .2s ease}.s button:hover{text-decoration-color:currentColor}
.pn{display:none;margin-bottom:10px;color:var(--quiet)}
.w h2{font-size:clamp(40px,5vw,64px);font-weight:900;font-stretch:var(--display);line-height:.96;margin-bottom:8px}
.w .sub,.wt p{margin:0 0 24px;font-size:19px;font-weight:400;font-stretch:100%;display:block}
.w .f{margin-bottom:20px}.ob{font-weight:400;color:var(--quiet);margin-left:6px}
.e{display:none;color:var(--bad);font-weight:700;margin-top:6px}.f.i .e{display:block}.f.i input{border-color:var(--bad)}
.tr{display:none;margin:12px 0;padding:14px 18px;border-radius:var(--r);background:var(--paper);font-weight:600;overflow-wrap:anywhere}
.tr.ok,.tr.fl,.tr.ld{display:block}.tr.ok{color:var(--good)}.tr.fl{color:var(--bad)}.tr .b{display:block;margin-top:10px}
.a{display:flex;flex-wrap:wrap;gap:8px;margin-top:28px}
.fe{padding:8px 0}
.dv{height:20px}details summary{cursor:pointer;margin:12px 0}
.row{display:flex;justify-content:space-between;gap:20px;padding:8px 0}.row strong{text-align:right;overflow-wrap:anywhere;min-width:0}
@media(max-width:860px){.server-layout,.w{grid-template-columns:minmax(0,1fr)}.w{gap:18px}.p{grid-auto-flow:column;grid-auto-columns:1fr;gap:6px}.s{min-height:10px;height:10px;border-radius:5px;background:var(--paper);font-size:0}.s::before,.s button{display:none}.s.d,.s.c{background:var(--ink)}.pn{display:block}}
@media(max-width:640px){.ci{min-height:0;padding:14px 18px}.settings-grid,.command-grid{gap:40px}.save-bar{border-radius:var(--r);padding:16px}.save-bar .btn{flex:1 1 auto}.a .b{flex:1 1 auto}}
`;

export const LOGIN_CSS = `
#sea{display:block;z-index:0}
.login{position:relative;z-index:1;min-height:100vh;padding:clamp(28px,7vh,72px) clamp(20px,6vw,88px) 42vh}
.login form{display:flex;flex-direction:column;gap:22px;max-width:760px;transition:transform .35s ease-in,opacity .25s ease-in}
.login form.gone{transform:translateY(-40px);opacity:0}
.login h1{font-size:clamp(72px,13vw,176px);line-height:.86;font-weight:900;font-stretch:var(--display);letter-spacing:-.012em}
.login-row{display:flex;flex-wrap:wrap;align-items:flex-end;gap:14px}
.login-row label{flex:1 1 200px;display:flex;flex-direction:column;gap:6px;font-weight:600}
.login .in{height:56px;border-color:var(--ink);font-size:19px}.login .go{min-width:140px;font-size:19px}
#notice{min-height:24px;font-weight:700}
.login .foot{position:absolute;left:0;bottom:0;z-index:1;padding:0 clamp(20px,6vw,88px) 20px;color:#14203A}
@media(max-width:640px){.login .go{width:100%}}
`;

// Served at /favicon.ico so browsers stop logging a 404 on every page load.
// The "r." mark: the wordmark's first letter and its dot. tools/desktop
// draws the same shapes for the tray icon; keep the two in step.
export const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#14203A"/><path d="M21 50V30a14 14 0 0 1 14-14h6" fill="none" stroke="#FFFFFF" stroke-width="9"/><circle cx="45" cy="45" r="6" fill="#FF9466"/></svg>`;

export const SCENE_TOOLS_HTML = `<label class="pick" for="scene">Fondo<select id="scene" onchange="setScene(this.value)"><option value="aurora">Niebla</option><option value="ember">Atardecer</option><option value="ocean">Océano</option><option value="off">Blanco</option></select></label><button class="ch" id="motionToggle" type="button" onclick="toggleMotion()" aria-pressed="false">Pausar movimiento</button>`;

// Merging drops (goo) and melting letters (melt): blur, then a hard alpha
// threshold. liquid.js drives the two melt values while a title changes.
export const LIQUID_FILTERS_HTML = `<svg width="0" height="0" style="position:absolute;width:0;height:0" aria-hidden="true"><filter id="goo" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="9"/><feColorMatrix values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 24 -10"/></filter><filter id="melt" x="-10%" y="-20%" width="120%" height="150%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency="0.006 0.011" numOctaves="1" seed="4" result="n"/><feDisplacementMap id="meltWobble" in="SourceGraphic" in2="n" scale="0" xChannelSelector="R" yChannelSelector="G"/><feGaussianBlur id="meltSmooth" stdDeviation="3"/><feColorMatrix values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 34 -13"/></filter></svg>`;

// Everyone gets one color for their songs, messages and name in the
// channel list. ambience.js repeats this exact FNV-1a hash and palette, so
// the server-rendered first paint and later client updates agree.
const PEOPLE_COLORS = [
  "#FF9466",
  "#FFD15C",
  "#8FB8FF",
  "#7FD6B4",
  "#FF9EBB",
  "#C4B0FF",
  "#D3E36B",
  "#7CD3E6",
] as const;

export const IDLE_COLOR = "#8FB8FF";

export function personColor(name: string | undefined): string {
  const text = (name === undefined || name === "" ? "?" : name).toLowerCase();
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return PEOPLE_COLORS[(hash >>> 0) % PEOPLE_COLORS.length]!;
}

export const AMBIENCE_JS = panelScript("ambience");
