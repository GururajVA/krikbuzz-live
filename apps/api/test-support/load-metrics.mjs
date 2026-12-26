import { monitorEventLoopDelay, performance } from 'node:perf_hooks';

const delay = monitorEventLoopDelay({ resolution: 10 });
let started;
let sample;
let peakRss = 0;

process.on('message', (request) => {
  if (request === 'start-measurement') {
    started = { at: performance.now(), cpu: process.cpuUsage() };
    peakRss = process.memoryUsage.rss();
    delay.reset();
    delay.enable();
    sample = setInterval(() => (peakRss = Math.max(peakRss, process.memoryUsage.rss())), 250);
    sample.unref();
    process.send?.({ kind: 'measurement-started' });
  } else if (request === 'end-measurement' && started) {
    clearInterval(sample);
    delay.disable();
    const { user, system } = process.cpuUsage(started.cpu);
    process.send?.({
      kind: 'measurement-ended',
      cpuMs: (user + system) / 1_000,
      oneCoreCpuPercent: (user + system) / (performance.now() - started.at) / 10,
      peakRssMiB: Math.max(peakRss, process.memoryUsage.rss()) / 1024 ** 2,
      loopP99Ms: delay.percentile(99) / 1_000_000,
      loopMaxMs: delay.max / 1_000_000,
    });
  }
});
