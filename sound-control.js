// Optional, local loudness gesture. Only an envelope reaches the game.
// No speech service, recording, or audible mic monitoring.
(() => {
  'use strict';
  const release = (stream) => stream?.getTracks().forEach((t) => t.stop());
  const cancelled = () => new DOMException('Microphone start cancelled', 'AbortError');

  // Look for a voiced burst lasting two blocks, or a shorter but louder clap.
  // A single high sample (a click or digital glitch) is not sufficient.
  function envelope(buffer, blockSize) {
    let previous = 0,
      voiced = 0,
      clap = 0;
    for (let end = buffer.length; end >= blockSize; end -= blockSize) {
      let sum = 0,
        peak = 0;
      for (let i = end - blockSize; i < end; i++) {
        const x = buffer[i];
        sum += x * x;
        peak = Math.max(peak, Math.abs(x));
      }
      const rms = Math.sqrt(sum / blockSize);
      voiced = Math.max(voiced, Math.min(rms, previous));
      if (peak > rms * 2.5 && peak < rms * 14) clap = Math.max(clap, rms * 0.7);
      previous = rms;
    }
    return Math.max(voiced, clap);
  }

  window.AirVoice = class AirVoice {
    static get supported() {
      return !!(navigator.mediaDevices?.getUserMedia && (window.AudioContext || window.webkitAudioContext));
    }

    constructor() {
      this.stop();
    }

    async start(ctx) {
      this.stop();
      if (!AirVoice.supported || !ctx?.createMediaStreamSource) {
        throw new DOMException('Web Audio microphone unavailable', 'NotSupportedError');
      }
      if (ctx.state === 'closed') throw new DOMException('Audio context closed', 'InvalidStateError');

      // iOS may require resume() while the initiating tap is still active.
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
      const request = (this.request = {});
      const abort = new Promise((_, reject) => {
        request.cancel = () => reject(cancelled());
      });
      try {
        const permission = navigator.mediaDevices
          .getUserMedia({
            video: false,
            audio: {
              channelCount: 1,
              echoCancellation: true,
              autoGainControl: false,
              noiseSuppression: true,
            },
          })
          .then((stream) => {
            // Browsers cannot dismiss an open permission prompt on our behalf.
            if (request !== this.request) {
              release(stream);
              throw cancelled();
            }
            this.stream = stream;
          });
        await Promise.race([permission, abort]);
        if (request !== this.request) throw cancelled();
        request.cancel = null;
        this.ctx = ctx;
        const track = (this.track = this.stream.getAudioTracks()[0]);
        if (!track || track.readyState === 'ended') throw new DOMException('No live mic', 'NotReadableError');
        track.onended = () => {
          if (request === this.request) this.fail();
        };
        const source = ctx.createMediaStreamSource(this.stream);
        this.nodes = [source];
        const highpass = ctx.createBiquadFilter();
        highpass.type = 'highpass';
        highpass.frequency.value = 115;
        const analyser = (this.analyser = ctx.createAnalyser());
        // Keep roughly 85 ms of recent audio, including between slower video frames.
        analyser.fftSize = Math.min(16384, Math.max(512, 2 ** Math.round(Math.log2(ctx.sampleRate * 0.085))));
        this.samples = new Float32Array(analyser.fftSize);
        this.blockSize = Math.round(ctx.sampleRate * 0.012);
        const silent = ctx.createGain();
        silent.gain.value = 0;
        this.nodes.push(highpass, analyser, silent);
        source.connect(highpass);
        highpass.connect(analyser);
        analyser.connect(silent);
        silent.connect(ctx.destination);
      } catch (error) {
        if (request === this.request) this.stop();
        throw error;
      }
    }

    poll(now, armed) {
      const result = { level: 0, calibrated: false, triggered: false, failed: this.failed };
      if (!this.analyser) return result;
      if (this.track.readyState === 'ended' || this.ctx.state === 'closed' || this.stream.active === false) {
        this.fail();
        result.failed = true;
        return result;
      }
      if (this.ctx.state !== 'running' || this.track.muted || !this.track.enabled) {
        this.unavailableSince ??= now;
        this.quietSince = null;
        if (now - this.unavailableSince > 2200) {
          this.fail();
          result.failed = true;
        }
        return result;
      }
      this.unavailableSince = null;
      const dt = Math.max(0, Math.min(120, now - (this.last ?? now)));
      this.last = now;
      this.since ??= now;
      this.analyser.getFloatTimeDomainData(this.samples);
      const strength = envelope(this.samples, this.blockSize);
      if (this.calibration) {
        this.calibration.push(strength);
        if (now - this.since >= 650 && this.calibration.length >= 5) {
          const values = this.calibration.sort((a, b) => a - b);
          this.floor = values[Math.floor(values.length * 0.35)];
          this.calibration = null;
        }
      }
      const gate = Math.min(0.24, Math.max(0.018, this.floor * 3.2));
      this.level = Math.min(1, Math.max(strength / gate, this.level * Math.exp(-dt / 125)));
      result.level = this.level;
      result.calibrated = !this.calibration;

      // Require a new onset after sustained noise, countdown, or a spent charge.
      if (strength < gate * 0.58) this.quietSince ??= now;
      if (strength >= gate) {
        result.triggered =
          !!armed &&
          result.calibrated &&
          this.quietSince !== null &&
          now - this.quietSince >= 140 &&
          now - this.lastFire > 600;
        if (result.triggered) this.lastFire = now;
        this.quietSince = null;
      }
      // Follow changes in room volume without letting one clap raise the gate.
      const target = Math.min(strength, gate * 0.8);
      this.floor += (target - this.floor) * (1 - Math.exp(-dt / (target < this.floor ? 450 : 2000)));
      return result;
    }

    fail() {
      this.stop();
      this.failed = true;
    }

    stop() {
      this.request?.cancel?.();
      this.request = null;
      if (this.track) this.track.onended = null;
      release(this.stream);
      for (const node of this.nodes || []) node.disconnect();
      this.nodes = this.ctx = this.stream = this.track = this.analyser = this.samples = null;
      this.quietSince = this.last = this.since = this.unavailableSince = null;
      this.level = 0;
      this.floor = 0.003;
      this.lastFire = -Infinity;
      this.calibration = [];
      this.failed = false;
    }
  };
})();
