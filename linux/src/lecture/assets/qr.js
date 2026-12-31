// SPDX-License-Identifier: GPL-3.0-or-later
// Dessiner un QR code et en lire un avec l'appareil photo (même code sur Android et sur PC).
// Utilise qrcode.js (MIT) et jsqr.js (Apache-2.0).
'use strict';
(function () {
  const MARGIN = 4; // bord blanc obligatoire, en carrés

  /** Dessine « text » (ASCII) dans le canvas, au plus « size » pixels de côté. */
  function draw(canvas, text, size) {
    const code = qrcode(0, text.length > 700 ? 'L' : 'M');
    code.addData(text, 'Byte');
    code.make();
    const count = code.getModuleCount() + 2 * MARGIN;
    const cell = Math.max(2, Math.floor(size / count));
    canvas.width = canvas.height = cell * count;
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = '#000';
    for (let y = 0; y < code.getModuleCount(); y++) {
      for (let x = 0; x < code.getModuleCount(); x++) {
        if (code.isDark(y, x)) g.fillRect((x + MARGIN) * cell, (y + MARGIN) * cell, cell, cell);
      }
    }
  }

  const PROBLEMS = {
    NotAllowedError: 'L\'accès à l\'appareil photo a été refusé.',
    SecurityError: 'L\'accès à l\'appareil photo a été refusé.',
    NotFoundError: 'Aucune caméra trouvée sur cet appareil.',
    OverconstrainedError: 'Aucune caméra trouvée sur cet appareil.',
    NotReadableError: 'La caméra est occupée par une autre application.',
  };

  /**
   * Filme avec la caméra et appelle found(texte) pour chaque QR code vu, jusqu'à ce que
   * found renvoie vrai ou que stop() soit appelé.
   */
  function scan(video, { found, failed }) {
    let stream = null, timer = null, over = false;
    const canvas = document.createElement('canvas');
    const g = canvas.getContext('2d', { willReadFrequently: true });

    function stop() {
      over = true;
      clearTimeout(timer);
      if (stream) for (const track of stream.getTracks()) track.stop();
      stream = null;
      video.srcObject = null;
    }

    function look() {
      if (over) return;
      const w = video.videoWidth, h = video.videoHeight;
      if (w && h) {
        const scale = Math.min(1, 900 / Math.max(w, h)); // assez fin, sans faire chauffer
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
        g.drawImage(video, 0, 0, canvas.width, canvas.height);
        const image = g.getImageData(0, 0, canvas.width, canvas.height);
        const result = jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' });
        if (result && result.data && found(result.data)) return stop();
      }
      timer = setTimeout(look, 150);
    }

    const fail = e => {
      if (over) return;
      stop();
      failed(PROBLEMS[e && e.name] || 'Impossible d\'utiliser l\'appareil photo.');
    };
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setTimeout(() => fail({ name: 'NotFoundError' }), 0);
    } else {
      navigator.mediaDevices.getUserMedia({ audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } })
          .then(s => {
            if (over) return s.getTracks().forEach(t => t.stop()); // fermé entre-temps
            stream = s;
            video.srcObject = s;
            video.play().catch(() => {});
            look();
          }, fail);
    }
    return { stop };
  }

  globalThis.Qr = { draw, scan };
})();
