import {applianceEndpoint,applianceRequest,                  } from '../../adapters/native-appliance-runtime.js';
import {productText as T} from '../global/preferences/language-policy.js';

const namedKeys                       = {
  Escape:'esc',Enter:'ret',Tab:'tab',Backspace:'backspace',CapsLock:'caps_lock',Space:'spc',
  AltLeft:'alt',AltRight:'alt_r',ControlLeft:'ctrl',ControlRight:'ctrl_r',ShiftLeft:'shift',ShiftRight:'shift_r',
  MetaLeft:'meta_l',MetaRight:'meta_r',ArrowLeft:'left',ArrowRight:'right',ArrowUp:'up',ArrowDown:'down',
  PageUp:'pgup',PageDown:'pgdn',Home:'home',End:'end',Insert:'insert',Delete:'delete',Minus:'minus',Equal:'equal',
  BracketLeft:'bracket_left',BracketRight:'bracket_right',Backslash:'backslash',Semicolon:'semicolon',
  Quote:'apostrophe',Backquote:'grave',Comma:'comma',Period:'dot',Slash:'slash',
};
const buttonNames = ['left','middle','right'];
const keyName = (code       ) => namedKeys[code] || (/^(?:Key[A-Z]|Digit[0-9]|F(?:[1-9]|1[0-2]))$/.test(code) ?
  code.replace(/^(Key|Digit)/,'').toLowerCase() : null);
                                                                                             

export class GuestDisplay {
  timer        = 0;
  generation = 0;
  active = false;
  captured = false;
  mode                = 'fit';
  previous = '';
  attachment = crypto.randomUUID();
  custody                      = null;
  releasedAttachment             = null;
  queue = Promise.resolve();
  releaseAcknowledged                       = null;
  canvas                  ;
  output                  ;
  captureButton                  ;
  events = new AbortController();
  binding              ;

  constructor(root            ,binding              ) {
    this.binding = binding;
    this.canvas = root.querySelector('canvas');
    this.output = root.querySelector('output');
    this.captureButton = root.querySelector('[data-display-capture]');
    const options = {signal:this.events.signal};
    this.captureButton.addEventListener('click', () => {
      if (this.captured) this.release();
      else {
        if (!this.active || this.captureButton.disabled) return;
        this.capture();
      }
    },options);
    root.querySelector('[data-display-fit]').addEventListener('click', () => {
      this.mode = this.mode === 'fit' ? 'actual' : 'fit';
      this.canvas.dataset.fit = this.mode;
    },options);
    this.canvas.addEventListener('blur', () => this.release(),options);
    window.addEventListener('blur', () => this.release(),options);
    window.addEventListener('pagehide', () => { this.release(); },options);
    for (const eventType of ['keydown','keyup']         ) this.canvas.addEventListener(eventType,event => {
      if (!this.active || !this.captured) return;
      if (event.code === 'Escape' && event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        this.release();
        this.captureButton.focus();
        return;
      }
      const key = keyName(event.code);
      if (!key) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) this.send({kind:'key',key,down:eventType === 'keydown'});
    },options);
    for (const eventType of ['pointerdown','pointerup','pointermove']         ) {
      this.canvas.addEventListener(eventType,event => {
        if (!this.active || !this.captured || !this.canvas.width) return;
        event.preventDefault();
        event.stopPropagation();
        const rect = this.canvas.getBoundingClientRect();
        const fitted = this.mode === 'fit' ? Math.min(rect.width / this.canvas.width,rect.height / this.canvas.height) : 1;
        const renderedWidth = this.canvas.width * fitted, renderedHeight = this.canvas.height * fitted;
        if (!renderedWidth || !renderedHeight) return;
        const left = rect.left + (rect.width - renderedWidth) / 2, top = rect.top + (rect.height - renderedHeight) / 2;
        const coordinate = (value       ,min       ,size       ) =>
          Math.max(0,Math.min(32767,Math.round((value - min) * 32767 / size)));
        const position = {kind:'position',x:coordinate(event.clientX,left,renderedWidth),
          y:coordinate(event.clientY,top,renderedHeight)};
        if (eventType === 'pointermove') {
          this.pendingPosition = position;
          if (!this.positionFrame) this.positionFrame = requestAnimationFrame(() => {
            this.positionFrame = 0;
            if (this.captured && this.pendingPosition) this.send(this.pendingPosition);
            this.pendingPosition = null;
          });
        } else if (buttonNames[event.button]) {
          if (eventType === 'pointerdown') this.canvas.setPointerCapture(event.pointerId);
          this.send(position);
          this.send({kind:'button',button:buttonNames[event.button],down:eventType === 'pointerdown'});
        }
      },options);
    }
    this.canvas.addEventListener('pointercancel', () => this.release(),options);
    this.canvas.addEventListener('contextmenu', event => { if (this.captured) event.preventDefault(); },options);
  }

  pendingPosition             = null;
  positionFrame = 0;

  capture() {
    const attachment = crypto.randomUUID(), custody = new AbortController();
    this.attachment = attachment;
    this.custody = custody;
    this.captured = true;
    this.captureButton.setAttribute('aria-pressed','true');
    this.canvas.focus();
    const lost = (error     ) => {
      if (this.custody !== custody) return;
      this.release();
      if (error) this.output.textContent = String(error.message || error);
    };
    const opened = this.queue.then(async () => {
      if (custody.signal.aborted) return;
      const response = await fetch(applianceEndpoint('display-custody'),{
        method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({...this.binding,attachment}),signal:custody.signal,
      });
      if (!response.ok) {
        const failure=await response.json();
        throw Error(failure.code || 'APPLIANCE_DISPLAY_CUSTODY_UNAVAILABLE');
      }
      if (!response.body) throw Error('APPLIANCE_DISPLAY_CUSTODY_UNAVAILABLE');
      const reader=response.body.getReader(), decoder=new TextDecoder();
      let line='';
      while (!line.includes('\n')) {
        const next=await reader.read();
        if(next.done)throw Error('APPLIANCE_DISPLAY_CUSTODY_CLOSED');
        line+=decoder.decode(next.value,{stream:true});
      }
      const receipt=JSON.parse(line.slice(0,line.indexOf('\n')));
      if(receipt.ok!==true||receipt.claimed!==true||receipt.attachment!==attachment)throw Error('APPLIANCE_DISPLAY_CUSTODY_RECEIPT_MISMATCH');
      // A stream's end (including provider retirement) disables this capture,
      // never the capture created later by another claim.
      void (async()=>{while(!(await reader.read()).done){} lost();})().catch(lost);
    });
    this.queue=opened.catch(lost);
  }

  send(intent       ,attachment=this.attachment) {
    const dispatch=this.queue.then(() =>
      applianceRequest                     ('display-input',{...this.binding,attachment,...intent}));
    this.queue = dispatch.then(() => {},error => {
      this.output.textContent = String(error.message || error);
    });
    return dispatch;
  }

  release() {
    if (!this.captured) return;
    this.captured = false;
    this.captureButton.setAttribute('aria-pressed','false');
    const attachment=this.attachment,custody=this.custody;
    this.custody=null;
    this.releasedAttachment=attachment;
    // Abort even while the claim is pending; its server-side close fence
    // prevents a delayed claim from resurrecting a retired attachment.
    custody?.abort();
    this.releaseAcknowledged=this.send({kind:'release'},attachment).then(receipt=>receipt.released===true,()=>false);
  }

  async confirmReleased() {
    await this.queue;
    if(this.releasedAttachment&&this.releaseAcknowledged&&!(await this.releaseAcknowledged)){
      // A lost response does not mean the provider still holds this input.
      // Retry the attachment-scoped release readback, not a new claim.
      this.releaseAcknowledged=this.send({kind:'release'},this.releasedAttachment).then(receipt=>receipt.released===true,()=>false);
      if(!(await this.releaseAcknowledged))throw Error('APPLIANCE_DISPLAY_RELEASE_UNCONFIRMED');
    }
  }

  setActive(active        ) {
    if (this.active === active) return;
    this.active = active;
    const generation = ++this.generation;
    clearTimeout(this.timer);
    if (active) void this.refresh(generation);
    else this.release();
  }

  setInputAllowed(allowed        ) {
    this.captureButton.disabled=!allowed;
    if(!allowed)this.release();
  }

  async refresh(generation       ) {
    try {
      const {frame} = await applianceRequest                    ('frame',{...this.binding,previous:this.previous});
      if (this.generation !== generation) return;
      if (!frame.unchanged) this.paint(frame);
      this.previous = frame.revision;
      this.output.textContent = '';
    } catch (error) {
      if (this.generation !== generation) return;
      this.output.textContent = String(error.message || error);
      this.release();
      if (error.message === 'APPLIANCE_CHANNEL_NOT_CURRENT') {
        this.setActive(false);
        return;
      }
    }
    if (this.generation === generation && this.active) {
      this.timer = window.setTimeout(() => void this.refresh(generation),250);
    }
  }

  paint({width,height,rgb}           ) {
    const source = atob(rgb);
    if (source.length !== width * height * 3) throw Error('APPLIANCE_FRAME_SIZE_INVALID');
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    const context = this.canvas.getContext('2d',{alpha:false});
    const image = context.createImageData(width,height);
    for (let si=0,di=0;si<source.length;si+=3,di+=4) {
      image.data[di] = source.charCodeAt(si);
      image.data[di+1] = source.charCodeAt(si+1);
      image.data[di+2] = source.charCodeAt(si+2);
      image.data[di+3] = 255;
    }
    context.putImageData(image,0,0);
  }

  dispose() {
    this.setActive(false);
    this.release();
    this.events.abort();
    cancelAnimationFrame(this.positionFrame);
  }
}

export function guestDisplayMarkup() {
  return '<div class="cep-device-display"><div class="cep-device-display-tools">' +
    '<button type="button" class="btn" data-display-capture aria-pressed="false">' +
    T('التقاط الإدخال · Shift+Esc للتحرير','Capture input · Shift+Esc to release') + '</button>' +
    '<button type="button" class="btn" data-display-fit>' + T('ملاءمة / الحجم الفعلي','Fit / Actual size') + '</button>' +
    '<output aria-live="polite"></output></div><div class="cep-device-display-viewport">' +
    '<canvas data-fit="fit" tabindex="0" aria-label="' + T('شاشة جهاز افتراضي','Virtual device screen') +
    '"></canvas></div></div>';
}
