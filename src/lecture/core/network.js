// SPDX-License-Identifier: GPL-3.0-or-later
// Coupure internet : reconnaître l'erreur, et ne pas perdre la place pendant ce temps.
'use strict';

// erreurs d'une connexion coupée ou instable (et non d'un refus, d'une page absente ou d'un certificat)
const LOST = /^(net::)?ERR_(INTERNET_DISCONNECTED|NETWORK_CHANGED|NETWORK_IO_SUSPENDED|NETWORK_ACCESS_DENIED|NAME_NOT_RESOLVED|NAME_RESOLUTION_FAILED|CONNECTION_(RESET|CLOSED|REFUSED|ABORTED|TIMED_OUT|FAILED)|ADDRESS_UNREACHABLE|EMPTY_RESPONSE|TIMED_OUT|PROXY_CONNECTION_FAILED|HTTP2_PING_FAILED|QUIC_PROTOCOL_ERROR)$/;

const isLost = error => LOST.test(String(error || ''));

// dans une même image : avant elle (gap), dedans (frac), après elle (past)
const depth = p => (p.past !== undefined ? [2, p.past] : p.gap !== undefined ? [0, -p.gap] : [1, p.frac || 0]);

/** La position « a » est-elle avant la position « b » dans le chapitre ? */
function behind(a, b) {
  if (!a || !b) return false;
  if (typeof a.sel === 'number' && typeof b.sel === 'number' && a.sel !== b.sel) return a.sel < b.sel;
  if (typeof b.n === 'number') {
    if (typeof a.n !== 'number') return true; // plus aucune image repérée : on garde celle qu'on connaît
    if (a.n !== b.n) return a.n < b.n;
    const [kindA, valueA] = depth(a);
    const [kindB, valueB] = depth(b);
    return kindA !== kindB ? kindA < kindB : valueA < valueB;
  }
  return (a.ratio || 0) < (b.ratio || 0);
}

module.exports = { isLost, behind };
