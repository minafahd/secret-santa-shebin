const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
require('./db');
const apiRoutes = require('./routes');

const app = express();
const PORT = Number(process.env.PORT || 3456);
const DIST_DIR = path.join(__dirname, '..', 'dist');

app.use(express.json({ limit: '1mb' }));

app.use('/api', apiRoutes);

if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('/{*splat}', (req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'Not found' });
    }
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res.send(
      '<html dir="rtl"><body><h2>Secret Santa — شباب شبين الكوم</h2><p>Run <code>npm run build</code> to build the frontend.</p></body></html>'
    );
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Secret Santa — شباب شبين الكوم running at http://localhost:${PORT}`);
});
