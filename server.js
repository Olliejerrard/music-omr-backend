const express = require('express');
const multer = require('multer');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const cors = require('cors');
const { v4: uuidv4 } = require('uuid');

const app = express();
const PORT = 8080;

app.use(cors());

// ----- Multer setup for uploads -----

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, '/tmp/uploads');
  },
  filename: (req, file, cb) => {
    const uniqueSuffix =
      Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(
      null,
      'upload-' + uniqueSuffix + path.extname(file.originalname)
    );
  },
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB limit
  fileFilter: (req, file, cb) => {
    const allowedTypes = /pdf|png|jpg|jpeg|tiff|tif/;
    const extname = allowedTypes.test(
      path.extname(file.originalname).toLowerCase()
    );
    const mimetype = allowedTypes.test(file.mimetype);

    if (extname && mimetype) {
      return cb(null, true);
    } else {
      cb(
        new Error(
          'Only PDF, PNG, JPG, JPEG, and TIFF files are allowed'
        )
      );
    }
  },
});

// ----- Small helpers -----

function runCommand(cmd, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, options, (error, stdout, stderr) => {
      if (error) {
        console.error(`Command error (${cmd}):`, error);
        if (stderr) console.error('stderr:', stderr.toString());
        return reject(error);
      }
      resolve({ stdout: stdout.toString(), stderr: stderr.toString() });
    });
  });
}

function deleteRecursive(targetPath) {
  try {
    if (!targetPath || !fs.existsSync(targetPath)) return;
    const stat = fs.lstatSync(targetPath);
    if (stat.isDirectory()) {
      const entries = fs.readdirSync(targetPath);
      for (const e of entries) {
        deleteRecursive(path.join(targetPath, e));
      }
      fs.rmdirSync(targetPath);
    } else {
      fs.unlinkSync(targetPath);
    }
  } catch (e) {
    console.error('Cleanup error:', e.message);
  }
}

// ----- Health check -----

app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'Audiveris OMR Server' });
});

// ----- Hybrid OMR: Preprocess + Audiveris -----

async function runAudiverisHybrid(inputFile, outputDir) {
  const scriptPath = './backend/preprocess_and_audiveris.py';

  if (!fs.existsSync(scriptPath)) {
    throw new Error('Preprocessor script not found');
  }

  console.log('Processing file:', inputFile);
  console.log('Output directory:', outputDir);
  console.log(
    `Executing hybrid OMR: python3 ${scriptPath} ${inputFile} ${outputDir}`
  );

  const { stdout, stderr } = await runCommand('python3', [
    scriptPath,
    inputFile,
    outputDir,
  ]);

  if (stderr && stderr.trim().length > 0) {
    console.log('preprocess_and_audiveris stderr:', stderr);
  }

  const xmlPath = stdout.trim();
  if (!xmlPath) {
    console.log('Hybrid OMR returned no MusicXML path');
    return null;
  }

  if (!fs.existsSync(xmlPath)) {
    console.log('MusicXML path does not exist on disk:', xmlPath);
    return null;
  }

  console.log('MusicXML path from hybrid OMR:', xmlPath);
  return xmlPath;
}

// ----- MusicXML -> events JSON -----

async function convertMusicXmlToEvents(musicXMLPath) {
  const pythonScript = './backend/converter/musicxml_to_events.py';

  if (!fs.existsSync(pythonScript)) {
    throw new Error('Python converter script not found');
  }

  console.log(
    `Running Python converter: python3 ${pythonScript} ${musicXMLPath}`
  );

  const { stdout, stderr } = await runCommand('python3', [
    pythonScript,
    musicXMLPath,
  ]);

  if (stderr && stderr.trim().length > 0) {
    console.log('musicxml_to_events stderr:', stderr);
  }

  return stdout;
}

// ----- Main scan-events endpoint -----

app.post('/scan-events', upload.single('file'), async (req, res) => {
  let inputFile = null;
  let outputDir = null;

  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    inputFile = req.file.path;
    const inputBasename = path.basename(
      inputFile,
      path.extname(inputFile)
    );
    outputDir = `/tmp/output/${inputBasename}-${Date.now()}`;
    fs.mkdirSync(outputDir, { recursive: true });

    // 1) Hybrid OMR (preprocess + Audiveris)
    const musicXMLPath = await runAudiverisHybrid(inputFile, outputDir);

    if (!musicXMLPath) {
      return res.status(422).json({
        error:
          'No MusicXML file generated. The sheet music may not have been recognized.',
      });
    }

    // 2) Convert MusicXML -> JSON events
    const pythonOutput = await convertMusicXmlToEvents(musicXMLPath);

    let events;
    try {
      events = JSON.parse(pythonOutput);
    } catch (parseError) {
      console.error('Failed to parse Python output:', pythonOutput);
      return res.status(500).json({
        error: 'Failed to parse converter output',
        details: parseError.message,
      });
    }

    return res.json(events);
  } catch (error) {
    console.error('Error processing file:', error);
    let errorMessage = 'Failed to process file to events';

    if (error.message.includes('timeout')) {
      errorMessage =
        'Processing timeout - the file may be too complex or large';
    } else if (error.message.includes('No MusicXML')) {
      errorMessage = error.message;
    }

    return res.status(500).json({
      error: errorMessage,
      details: error.message,
    });
  } finally {
    if (inputFile) deleteRecursive(inputFile);
    if (outputDir) deleteRecursive(outputDir);
  }
});

// ----- Error handling -----

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res
        .status(400)
        .json({ error: 'File too large. Maximum size is 50MB' });
    }
    return res.status(400).json({ error: err.message });
  }

  if (err) {
    return res.status(400).json({ error: err.message });
  }

  next();
});

// ----- Start server -----

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Audiveris OMR Server running on port ${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/health`);
  console.log(`Scan endpoint: POST http://localhost:${PORT}/scan-events`);

  // Verify Audiveris is available
  runCommand('which', ['audiveris'])
    .then(({ stdout }) => {
      console.log(`Audiveris found at: ${stdout.trim()}`);
    })
    .catch(() => {
      console.error('WARNING: Audiveris not found in PATH');
    });
});

