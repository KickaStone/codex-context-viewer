import { parentPort, workerData } from 'node:worker_threads'
import { Store, DataError } from './store'
const store = new Store(workerData.home, workerData.demo)
parentPort!.on('message', async ({ id, path, search }) => {
  try {
    const value = await store.request(path, new URLSearchParams(search))
    parentPort!.postMessage({ id, status: 200, body: JSON.stringify(value) })
  } catch (err) {
    const error = err instanceof DataError ? err : new DataError(500, 'readError')
    parentPort!.postMessage({ id, status: error.status, body: JSON.stringify({ error: error.message }) })
  }
})
void store.refresh()
