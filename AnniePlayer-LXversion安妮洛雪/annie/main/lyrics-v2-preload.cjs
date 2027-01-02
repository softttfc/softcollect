'use strict';
// Preload for the Annie Lyric V2 transparent lyric window (same bridge as harness-v2/preload.cjs).
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('__lyricHost', {
  ready: () => ipcRenderer.send('lyric:ready'),
  onEvent: (cb) => {
    const fn = (_event, data) => cb(data);
    ipcRenderer.on('lyric:event', fn);
    return () => ipcRenderer.removeListener('lyric:event', fn);
  },
  send: (cmd, payload) => ipcRenderer.send('lyric:command', { cmd, payload: payload || {} })
});
