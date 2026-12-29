import { runJob, type RasterJob } from '@/nav/surveyAside'

self.onmessage = async ({ data }: MessageEvent<RasterJob>) => {
  try {
    const done = await runJob(data, (share) => self.postMessage(share))
    const parts = [done.cells, ...done.patches.map((p) => p.patch)].flatMap((v) => Object.values(v) as unknown as { buffer: ArrayBuffer }[])
    self.postMessage(done, { transfer: parts.map((v) => v.buffer) })
  } catch (err) {
    // An error in a promise does not reach the page by itself.
    setTimeout(() => { throw err })
  }
}
