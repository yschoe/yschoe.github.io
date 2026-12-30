'use strict';

const SOUND_PREF = 'shacky-web-3d.sound';
const EFFECT_GAIN = { step: 0.18, hit: 0.32, discover: 0.32 };

class ShackyAudio {
  constructor(button, assets) {
    this.button = button;
    this.assets = assets;
    this.enabled = true;
    this.themeActive = true;
    this.buffers = new Map();
    this.context = null;

    try {
      this.enabled = localStorage.getItem(SOUND_PREF) !== 'off';
    } catch {
      // The sound toggle also works when storage is unavailable on a local file.
    }

    this.updateButton();
    button.addEventListener('click', () => {
      this.enabled = !this.enabled;
      try {
        localStorage.setItem(SOUND_PREF, this.enabled ? 'on' : 'off');
      } catch {
        // Keep the preference for this session.
      }
      this.updateButton();
      this.updateMix();
      if (this.enabled) this.unlock();
    });
    document.addEventListener('visibilitychange', () => this.updateMix());
  }

  updateButton() {
    this.button.setAttribute('aria-pressed', String(this.enabled));
    this.button.title = this.enabled ? 'Mute sound' : 'Unmute sound';
  }

  unlock() {
    if (!this.enabled) return;
    if (!this.context) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      this.context = new Audio();
      this.master = this.context.createGain();
      this.master.gain.value = document.hidden ? 0 : 1;
      this.master.connect(this.context.destination);
      this.music = this.context.createGain();
      this.music.gain.value = this.themeActive ? 0.33 : 0;
      this.music.connect(this.master);

      for (const [name, encoded] of Object.entries(this.assets)) {
        const bytes = Uint8Array.from(atob(encoded), value => value.charCodeAt(0));
        this.context.decodeAudioData(bytes.buffer).then(buffer => {
          if (name === 'theme') {
            const source = this.context.createBufferSource();
            source.buffer = buffer;
            source.loop = true;
            source.connect(this.music);
            source.start();
          } else {
            this.buffers.set(name, buffer);
          }
        }).catch(() => {});
      }
    }
    if (this.context.state !== 'running') this.context.resume().catch(() => {});
  }

  setThemeActive(active) {
    this.themeActive = active;
    this.updateMix();
  }

  updateMix() {
    if (!this.context) return;
    const now = this.context.currentTime;
    this.master.gain.setTargetAtTime(this.enabled && !document.hidden ? 1 : 0, now, 0.025);
    this.music.gain.setTargetAtTime(this.themeActive ? 0.33 : 0, now, 0.15);
  }

  play(name) {
    if (!this.enabled || document.hidden || this.context?.state !== 'running') return;
    const buffer = this.buffers.get(name);
    if (!buffer) return;
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    source.buffer = buffer;
    gain.gain.value = EFFECT_GAIN[name];
    source.connect(gain);
    gain.connect(this.master);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    source.start();
  }
}
