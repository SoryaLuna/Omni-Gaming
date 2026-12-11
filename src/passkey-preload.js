'use strict';
// Clés d'accès (passkeys) : certains sites de connexion (Amazon, Microsoft…) ouvrent d'eux-mêmes la fenêtre de sécurité
// de Windows (« Choisir une clé d'accès ») dès que la page s'affiche. Dans les fenêtres de connexion et les boutiques de
// Omni Gaming, ce script — lancé avant la page, dans chaque cadre — dit au site que les clés d'accès ne sont pas
// disponibles : il propose alors le mot de passe, comme dans un navigateur sans clé d'accès.
// Réglable dans Options (« Bloquer les invites de clé d'accès »). Ce fichier doit rester autonome (aucun require relatif) :
// un script de préchargement « sandbox » n'en a pas le droit.
const { contextBridge } = require('electron');

function blockPasskeys() {
  try {
    var refuse = function () {
      var err;
      try { err = new DOMException('Les clés d\'accès sont désactivées dans Omni Gaming.', 'NotAllowedError'); } catch (e) { err = new Error('NotAllowedError'); err.name = 'NotAllowedError'; }
      return Promise.reject(err);
    };
    // Les fonctions sont enveloppées dans un « Proxy » plutôt que remplacées : leur nom, leur longueur et leur aspect « code natif »
    // restent ceux du vrai navigateur, car les protections anti-robots de certains sites (Ubisoft, Rockstar…) repèrent un navigateur
    // dont les fonctions de base ont été modifiées ou supprimées.
    var wrap = function (target, name, onCall) {
      var original = target[name];
      if (typeof original !== 'function') return;
      var desc = Object.getOwnPropertyDescriptor(target, name) || { writable: true, configurable: true, enumerable: false };
      var proxy = new Proxy(original, { apply: onCall });
      try { Object.defineProperty(target, name, { value: proxy, writable: desc.writable !== false, configurable: desc.configurable !== false, enumerable: !!desc.enumerable }); } catch (e) { try { target[name] = proxy; } catch (e2) { /* propriété non modifiable */ } }
    };
    var proto = window.CredentialsContainer && window.CredentialsContainer.prototype;
    if (proto) {
      ['get', 'create'].forEach(function (name) {
        wrap(proto, name, function (target, thisArg, args) {
          var options = args && args[0];
          if (options && typeof options === 'object' && options.publicKey) return refuse();
          return Reflect.apply(target, thisArg, args);
        });
      });
    }
    // « PublicKeyCredential » reste présent (comme dans tout Chrome) mais répond qu'aucun authentificateur n'est disponible :
    // les sites ne proposent alors pas la clé d'accès d'eux-mêmes.
    var pk = window.PublicKeyCredential;
    if (pk) {
      ['isUserVerifyingPlatformAuthenticatorAvailable', 'isConditionalMediationAvailable', 'isPasskeyPlatformAuthenticatorAvailable'].forEach(function (name) {
        wrap(pk, name, function () { return Promise.resolve(false); });
      });
    }
  } catch (e) { /* le site se débrouille alors comme d'habitude */ }
}

try {
  contextBridge.executeInMainWorld({ func: blockPasskeys });
} catch (e) { /* version d'Electron sans cette fonction : rien n'est bloqué, la fenêtre de Windows peut apparaître */ }

// Pour les tests (le script de préchargement réel n'exporte rien d'utile à la page).
module.exports = { blockPasskeys };
