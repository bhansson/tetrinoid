// The score API runs in its own process: npm run api
export default { server: { proxy: { '/api': 'http://127.0.0.1:8787' } } };
