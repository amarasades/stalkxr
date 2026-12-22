// Only a tab created for a pending desktop request gets a job.
(async () => {
  const send = msg => chrome.runtime.sendMessage(msg);
  const job = await send({type:"check"});
  if (!job) return;
  try {
    const result = await collectFollowers(job.handle, count => send({type:"progress", count}));
    await send({type:"done", ...result});
  } catch (error) {
    await send({type:"error", message:error.message}).catch(() => {});
  }
})();
