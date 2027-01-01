const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('errand', async (name, data) => { const r = await ipcRenderer.invoke('errand', name, data); if (r.bad) throw new Error(r.bad); return r.ok })
