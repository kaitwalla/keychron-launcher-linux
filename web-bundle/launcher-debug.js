/* Optional, passive diagnostics. Enable with ?debug=1. Never writes to a device. */
(() => {
  'use strict';
  if (new URLSearchParams(location.search).get('debug') !== '1') return;
  const entries = [];
  const hex = bytes => Array.from(bytes, n => n.toString(16).padStart(2, '0')).join(' ');
  const record = (type, data) => {
    const entry = {time: new Date().toISOString(), type, ...data};
    entries.push(entry);
    if (entries.length > 2000) entries.shift();
    console.debug('[Launcher diagnostic]', entry);
  };
  globalThis.launcherDebug = {
    entries, record,
    clear() {entries.length = 0;},
    download() {
      const url = URL.createObjectURL(new Blob([JSON.stringify(entries, null, 2)], {type: 'application/json'}));
      const a = document.createElement('a'); a.href = url; a.download = 'launcher-diagnostic.json'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };
  const watched = new WeakSet();
  const metadata = dev => ({model: dev.productName, vendorId: dev.vendorId, productId: dev.productId});
  const observe = dev => {
    if (watched.has(dev)) return;
    watched.add(dev);
    record('device', metadata(dev));
    dev.addEventListener('inputreport', event => {
      const bytes = new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength);
      record('hid-in', {...metadata(dev), reportId:event.reportId, payload:hex(bytes)});
      if (bytes[0] === 1) record('protocol', {...metadata(dev), viaProtocol:bytes[2], firmwareFamily:'Not identifiable from VIA version alone'});
      if (bytes[0] === 4 && bytes.length >= 6) record('keymap-readback', {...metadata(dev), layer:bytes[1], row:bytes[2], col:bytes[3], value:bytes[4] << 8 | bytes[5]});
    });
  };
  if (globalThis.HIDDevice) {
    const proto = HIDDevice.prototype, original = proto.sendReport;
    proto.sendReport = function(reportId, data) {
      observe(this);
      const bytes = ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data);
      record('hid-out', {...metadata(this), reportId, payload:hex(bytes)});
      return original.call(this, reportId, data);
    };
    const open = proto.open;
    proto.open = function(...args) {observe(this);return open.apply(this,args);};
  }
  record('startup', {href:location.href, note:'Passive logging; no device requests or writes are initiated.'});
})();
