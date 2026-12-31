// Rebuilds balibase.id once a day, so that new listings get their search pages (scripts/build-seo-pages.ts).
export default {
  async scheduled(_event, env) {
    const response = await fetch(env.DEPLOY_HOOK_URL, { method: 'POST' });
    if (!response.ok) throw new Error(`Deploy hook answered ${response.status}`);
  }
};
