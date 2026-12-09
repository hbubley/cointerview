// Load .env before any other module reads process.env. Imported first by index.ts (ES modules run imports in
// order). In production the host provides real environment variables and there's no .env file.
try {
  process.loadEnvFile('.env');
} catch {
  // no .env file
}

export const config = {
  port: Number(process.env.PORT || 3001),
  /** 127.0.0.1 locally so nothing else on the network can reach it; set HOST=0.0.0.0 when hosting. */
  host: process.env.HOST || '127.0.0.1',
  /** Local folders can only be read when the server runs on your own computer. */
  allowLocalRepos: process.env.ALLOW_LOCAL_REPOS !== 'false',
};
