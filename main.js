// playwright-bundler.js
const { chromium } = require('playwright');
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TARGET_URL = 'https://mouse.xyz';
const PORT = 8080;
const BUNDLE_DIR = './bundled';
const OFFLINE_MODE = true;

async function bundlePageWithJS(url) {
  if (OFFLINE_MODE) {
    console.log('OFFLINE_MODE is enabled, skipping bundling');
    return null;
  }

  const browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();
  
  const resources = new Map();
  
  // Use addInitScript for API mocking (compatible with older Playwright versions)
  try {
    await context.addInitScript(() => {
      // Mock navigator.hid to prevent USB device errors
      if (!navigator.hid) {
        Object.defineProperty(navigator, 'hid', {
          value: {
            addEventListener: () => {},
            removeEventListener: () => {},
            requestDevice: () => Promise.resolve([]),
            getDevices: () => Promise.resolve([])
          },
          writable: false,
          configurable: false
        });
      }
      
      // Mock navigator.usb
      if (!navigator.usb) {
        Object.defineProperty(navigator, 'usb', {
          value: {
            addEventListener: () => {},
            removeEventListener: () => {},
            requestDevice: () => Promise.resolve(null),
            getDevices: () => Promise.resolve([])
          },
          writable: false,
          configurable: false
        });
      }
      
      // Mock window.USB
      if (!window.USB) {
        window.USB = {
          requestDevice: () => Promise.resolve(null),
          getDevices: () => Promise.resolve([])
        };
      }
      
      // Mock other hardware APIs that might be missing
      if (!navigator.serial) {
        Object.defineProperty(navigator, 'serial', {
          value: {
            addEventListener: () => {},
            removeEventListener: () => {},
            requestPort: () => Promise.resolve(null),
            getPorts: () => Promise.resolve([])
          },
          writable: false,
          configurable: false
        });
      }
      
      console.log('Browser APIs mocked for capture');
    });
  } catch (e) {
    console.log('Init script not supported, will use runtime mocking only');
  }
  
  // Capture all responses
  page.on('response', async response => {
    const responseUrl = response.url();
    const contentType = response.headers()['content-type'] || '';
    
    try {
      if (shouldBundle(responseUrl, contentType)) {
        const buffer = await response.body();
        
        // Preserve the URL path structure
        const urlObj = new URL(responseUrl);
        const urlPath = urlObj.pathname;
        
        // Remove leading slash and use the path as-is
        const relativePath = urlPath.startsWith('/') ? urlPath.slice(1) : urlPath;
        
        // Create subdirectories if needed
        const fullPath = path.join(BUNDLE_DIR, relativePath);
        const dir = path.dirname(fullPath);
        
        if (!fs.existsSync(dir)) {
          fs.mkdirSync(dir, { recursive: true });
        }
        
        console.log('SAVING:', responseUrl, '->', relativePath);
        
        resources.set(responseUrl, {
          buffer,
          contentType,
          filename: relativePath,
          localPath: `/bundle/${relativePath}`
        });
        
        fs.writeFileSync(fullPath, buffer);
      }
    } catch (e) {
      console.log('Failed to bundle:', responseUrl, e.message);
    }
  });
  
  // Navigate with immediate API mocking
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    
    // Immediately inject API mocks after navigation
    await page.evaluate(() => {
      // Mock navigator.hid to prevent USB device errors
      if (!navigator.hid) {
        Object.defineProperty(navigator, 'hid', {
          value: {
            addEventListener: () => {},
            removeEventListener: () => {},
            requestDevice: () => {
              console.log('Mock HID: requestDevice called');
              return Promise.resolve([]);
            },
            getDevices: () => {
              console.log('Mock HID: getDevices called');
              return Promise.resolve([]);
            }
          },
          writable: false,
          configurable: false
        });
      }
      
      // Mock navigator.usb
      if (!navigator.usb) {
        Object.defineProperty(navigator, 'usb', {
          value: {
            addEventListener: () => {},
            removeEventListener: () => {},
            requestDevice: () => {
              console.log('Mock USB: requestDevice called');
              return Promise.resolve(null);
            },
            getDevices: () => Promise.resolve([])
          },
          writable: false,
          configurable: false
        });
      }
      
      // Mock window.USB
      if (!window.USB) {
        window.USB = {
          requestDevice: () => {
            console.log('Mock USB: requestDevice called');
            return Promise.resolve(null);
          },
          getDevices: () => Promise.resolve([])
        };
      }
      
      // Mock other hardware APIs
      if (!navigator.serial) {
        Object.defineProperty(navigator, 'serial', {
          value: {
            addEventListener: () => {},
            removeEventListener: () => {},
            requestPort: () => Promise.resolve(null),
            getPorts: () => Promise.resolve([])
          },
          writable: false,
          configurable: false
        });
      }
      
      console.log('Runtime API mocks injected');
    });
    
    // Wait for basic DOM structure
    await page.waitForFunction(() => {
      return document.readyState === 'complete' || 
             document.body.children.length > 1;
    }, { timeout: 10000 });
    
    // Try to wait for Vue components, but don't fail if they don't appear
    try {
      await page.waitForSelector('[data-v-], [class*="n-"], .vue-component', { timeout: 8000 });
      console.log('Vue components detected');
    } catch (e) {
      console.log('Vue components not detected, proceeding with basic content');
    }
    
    // Brief wait for any immediate Vue reactivity
    await page.waitForTimeout(3000);
    
  } catch (e) {
    console.log('Page load warning:', e.message);
    // Continue with whatever content we have
  }
  
  // Get HTML and rewrite URLs
  let html = await page.content();
  
  resources.forEach((resource, originalUrl) => {
    html = html.replace(new RegExp(escapeRegex(originalUrl), 'g'), resource.localPath);
  });
  
  // Runtime proxy with conditional API availability check
  const proxyScript = `
<script>
(function() {
  // Only provide mocks if the real APIs are not available
  if (!navigator.hid) {
    console.log('HID API not available in this browser, providing fallback');
    Object.defineProperty(navigator, 'hid', {
      value: {
        addEventListener: () => {},
        removeEventListener: () => {},
        requestDevice: () => {
          console.log('HID API not supported in this browser');
          return Promise.reject(new Error('HID API not supported'));
        },
        getDevices: () => {
          console.log('HID API not supported in this browser');
          return Promise.resolve([]);
        }
      },
      writable: false,
      configurable: false
    });
  } else {
    console.log('Real HID API is available');
  }
  
  if (!navigator.usb) {
    console.log('USB API not available in this browser, providing fallback');
    Object.defineProperty(navigator, 'usb', {
      value: {
        addEventListener: () => {},
        removeEventListener: () => {},
        requestDevice: () => {
          console.log('USB API not supported in this browser');
          return Promise.reject(new Error('USB API not supported'));
        },
        getDevices: () => Promise.resolve([])
      },
      writable: false,
      configurable: false
    });
  } else {
    console.log('Real USB API is available');
  }

  const bundledAssets = ${JSON.stringify(Object.fromEntries(
    Array.from(resources.entries()).map(([url, res]) => [url, res.localPath])
  ))};
  
  const originalFetch = window.fetch;
  window.fetch = function(url, options = {}) {
    const absolute = makeAbsolute(url);
    if (bundledAssets[absolute]) {
      return originalFetch(bundledAssets[absolute], options);
    }
    return originalFetch('/proxy?url=' + encodeURIComponent(absolute), options);
  };
  
  const OriginalXHR = window.XMLHttpRequest;
  window.XMLHttpRequest = function() {
    const xhr = new OriginalXHR();
    const originalOpen = xhr.open;
    xhr.open = function(method, url, async, user, password) {
      const absolute = makeAbsolute(url);
      if (bundledAssets[absolute]) {
        return originalOpen.call(this, method, bundledAssets[absolute], async, user, password);
      }
      return originalOpen.call(this, method, '/proxy?url=' + encodeURIComponent(absolute), async, user, password);
    };
    return xhr;
  };
  
  function makeAbsolute(url) {
    if (!url || url.startsWith('data:') || url.startsWith('blob:')) return url;
    if (url.match(/^https?:\\/\\//)) return url;
    if (url.startsWith('//')) return 'https:' + url;
    if (url.startsWith('/')) return window.location.origin + url;
    return new URL(url, window.location.href).href;
  }
  
  console.log('Bundled site loaded with conditional API support');
})();
</script>`;
  
  html = html.replace(/<\/head>/i, `${proxyScript}</head>`);
  
  await browser.close();
  return html;
}

function shouldBundle(url, contentType) {
  return contentType.includes('javascript') ||
         contentType.includes('css') ||
         contentType.includes('image/') ||
         contentType.includes('font') ||
         contentType.includes('wasm') ||
         url.endsWith('.js') ||
         url.endsWith('.css') ||
         url.endsWith('.png') ||
         url.endsWith('.jpg') ||
         url.endsWith('.svg') ||
         url.endsWith('.woff') ||
         url.endsWith('.woff2') ||
         url.endsWith('.ttf') ||
         url.endsWith('.eot') ||
         url.endsWith('.wasm');
}

function getExtension(url, contentType) {
  const urlExt = path.extname(new URL(url).pathname);
  if (urlExt) return urlExt;
  
  if (contentType.includes('javascript')) return '.js';
  if (contentType.includes('css')) return '.css';
  if (contentType.includes('png')) return '.png';
  if (contentType.includes('jpeg')) return '.jpg';
  if (contentType.includes('svg')) return '.svg';
  if (contentType.includes('wasm')) return '.wasm';
  if (contentType.includes('font')) return '.woff';
  return '.bin';
}

function escapeRegex(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Create bundle directory
if (!fs.existsSync(BUNDLE_DIR)) {
  fs.mkdirSync(BUNDLE_DIR, { recursive: true });
}

const app = express();

// Serve bundled assets
app.use('/bundle', express.static(BUNDLE_DIR));

// Redirect legacy asset paths
app.use('/assets', (req, res, next) => {
  const filename = path.basename(req.path);
  res.redirect(`/bundle/${filename}`);
});

// Proxy for runtime requests
app.get('/proxy', async (req, res) => {
  const targetUrl = req.query.url;
  if (!targetUrl) return res.status(400).send('Missing URL parameter');
  
  try {
    const browser = await chromium.launch();
    const context = await browser.newContext();
    const page = await context.newPage();
    
    const response = await page.goto(targetUrl, { waitUntil: 'networkidle0', timeout: 15000 });
    const buffer = await response.body();
    const contentType = response.headers()['content-type'] || 'application/octet-stream';
    
    res.set('Content-Type', contentType);
    res.set('Access-Control-Allow-Origin', '*');
    res.send(buffer);
    
    await browser.close();
  } catch (error) {
    console.error('Proxy error:', error.message);
    res.status(500).send('Proxy Error: ' + error.message);
  }
});

// Debug endpoint
app.get('/debug', (req, res) => {
  try {
    const files = fs.readdirSync(BUNDLE_DIR);
    const fileInfo = files.map(file => {
      const filePath = path.join(BUNDLE_DIR, file);
      const stats = fs.statSync(filePath);
      return {
        filename: file,
        path: `/bundle/${file}`,
        size: stats.size,
        modified: stats.mtime
      };
    });
    
    res.json({
      bundleDir: BUNDLE_DIR,
      files: fileInfo,
      totalFiles: files.length,
      totalSize: fileInfo.reduce((sum, file) => sum + file.size, 0)
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Main route
app.get('/', async (req, res) => {
  try {
    // In offline mode, serve the cached HTML if it exists
    if (OFFLINE_MODE) {
      const cachedHtmlPath = path.join(BUNDLE_DIR, 'index.html');
      if (fs.existsSync(cachedHtmlPath)) {
        console.log('Serving cached HTML from offline mode');
        const html = fs.readFileSync(cachedHtmlPath, 'utf8');
        res.set('Content-Type', 'text/html');
        res.set('Cache-Control', 'no-cache');
        res.send(html);
        return;
      } else {
        res.status(503).send(`
          <h1>Offline Mode</h1>
          <p>OFFLINE_MODE is enabled but no cached content found.</p>
          <p>Set OFFLINE_MODE=false and restart to fetch from ${TARGET_URL}</p>
        `);
        return;
      }
    }
    
    console.log(`Bundling ${TARGET_URL}...`);
    const html = await bundlePageWithJS(TARGET_URL);
    
    // Save the HTML for offline mode
    fs.writeFileSync(path.join(BUNDLE_DIR, 'index.html'), html);
    
    res.set('Content-Type', 'text/html');
    res.set('Cache-Control', 'no-cache');
    res.send(html);
  } catch (error) {
    console.error('Bundling error:', error);
    res.status(500).send(`
      <h1>Bundling Error</h1>
      <p>Failed to bundle the target site:</p>
      <pre>${error.message}</pre>
      <p><a href="/debug">View debug info</a></p>
    `);
  }
});

app.use(async (req, res, next) => {
  // Skip the root path and special endpoints
  if (req.path === '/' || req.path === '/proxy' || req.path === '/debug') {
    return next();
  }
  
  // Remove leading slash
  const filePath = req.path.startsWith('/') ? req.path.slice(1) : req.path;
  const fullPath = path.join(BUNDLE_DIR, filePath);
  
  console.log('Catch-all trying:', fullPath);
  
  if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
    return res.sendFile(path.resolve(fullPath));
  }
  
  // In offline mode, don't try to fetch from remote
  if (OFFLINE_MODE) {
    console.log('OFFLINE_MODE: File not found in cache:', req.path);
    res.status(404).end();
    return;
  }
  
  // If file doesn't exist, try to fetch it (only when not in offline mode)
  if (req.path.match(/\.(json|js|css|png|jpg|svg|woff|woff2)$/)) {
    console.log('Attempting to fetch missing resource from origin:', req.path);
    // ... rest of fetching code
  }
  
  res.status(404).end();
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`JS-preserving bundler running on http://0.0.0.0:${PORT}`);
  console.log(`Bundling: ${TARGET_URL}`);
  console.log(`Bundle directory: ${BUNDLE_DIR}`);
});