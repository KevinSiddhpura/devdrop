// The only things the page over the screen and the recorder's bar can do.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('devdrop', {
  about: () => ipcRenderer.invoke('about'),
  ready: () => ipcRenderer.send('ready'),
  choose: (choice) => ipcRenderer.send('choose', choice),
  recorder: () => ipcRenderer.invoke('recorder'),
  recorded: (bytes) => ipcRenderer.send('recorded', bytes),
  recordEnd: (problem) => ipcRenderer.send('record-end', problem),
  onStop: (run) => ipcRenderer.on('stop', () => run()),
});
