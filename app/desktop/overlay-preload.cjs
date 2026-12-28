// The only things the page over the screen, the recorder's bar and a pinned picture can do.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('devdrop', {
  about: () => ipcRenderer.invoke('about'),
  ready: () => ipcRenderer.send('ready'),
  choose: (choice) => ipcRenderer.send('choose', choice),
  recorder: () => ipcRenderer.invoke('recorder'),
  recorded: (bytes) => ipcRenderer.send('recorded', bytes),
  recordEnd: (problem) => ipcRenderer.send('record-end', problem),
  pinned: () => ipcRenderer.invoke('pinned'),
  pin: (what, how) => ipcRenderer.send('pin', what, how),
  onStop: (run) => ipcRenderer.on('stop', () => run()),
});
