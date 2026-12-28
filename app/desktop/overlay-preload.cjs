// The only things the page over the screen can do.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('devdrop', {
  about: () => ipcRenderer.invoke('about'),
  ready: () => ipcRenderer.send('ready'),
  choose: (choice) => ipcRenderer.send('choose', choice),
});
