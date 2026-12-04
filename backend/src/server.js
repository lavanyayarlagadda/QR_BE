
require("dotenv").config();
const express = require("express");
const multer = require("multer");
const QRCode = require("qrcode");
const cors = require("cors");
const { createClient } = require("@supabase/supabase-js");

const app = express();
const PORT = process.env.PORT || 5000;

// Allow frontend
app.use(
  cors({
    origin: "*",
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type"],
  })
);

app.use(express.json());

// Check environment variables
if (
  !process.env.SUPABASE_URL ||
  !process.env.SUPABASE_SERVICE_ROLE_KEY ||
  !process.env.SUPABASE_BUCKET_NAME
) {
  console.error("Missing Supabase credentials or bucket info");
  process.exit(1);
}

// Supabase client
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  }
);

const BUCKET_NAME = process.env.SUPABASE_BUCKET_NAME;

// Multer in-memory storage
const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50 MB
  },
});

// Your domain for generating URLs
const SERVER_DOMAIN = (
  process.env.SERVER_DOMAIN || `http://localhost:${PORT}`
).replace(/\/+$/, "");

// Upload PDF to Supabase
app.post("/upload", upload.single("pdf"), async (req, res) => {
  let stage = "File validation";

  try {
    if (!req.file) {
      return res.status(400).json({
        error: "No file uploaded",
      });
    }

    // Validate PDF
    if (
      req.file.mimetype !== "application/pdf" ||
      req.file.buffer.subarray(0, 5).toString() !== "%PDF-"
    ) {
      return res.status(400).json({
        error: "Only PDF files are allowed",
      });
    }

    console.log("File Name:", req.file.originalname);
    console.log("File Size:", req.file.size);
    console.log("File Type:", req.file.mimetype);
    console.log("Supabase Bucket:", BUCKET_NAME);

    const originalName = req.file.originalname.replace(
      /[^a-zA-Z0-9._-]/g,
      "_"
    );

    const fileName = `${Date.now()}-${originalName}`;

    stage = "Supabase Upload";

    console.log("Uploading file to Supabase...");

    const { data, error } = await supabase.storage
      .from(BUCKET_NAME)
      .upload(fileName, req.file.buffer, {
        contentType: "application/pdf",
        upsert: false,
      });

    if (error) {
      throw error;
    }

    console.log("Supabase Upload Successful:", data);

    stage = "URL Generation";

    // Generate URL using your existing domain
    const fileUrl = `${SERVER_DOMAIN}/download/${encodeURIComponent(
      fileName
    )}`;

    console.log("File URL:", fileUrl);

    stage = "QR Code Generation";

    const qrCodeDataUrl = await QRCode.toDataURL(fileUrl);

    console.log("QR Code Generated Successfully");

    return res.status(200).json({
      fileUrl,
      qrCode: qrCodeDataUrl,
    });
  } catch (err) {
    console.error("Failed Stage:", stage);
    console.error("Error Name:", err.name);
    console.error("Error Message:", err.message);
    console.error("Error Details:", err);

    return res.status(500).json({
      error: "File upload process failed",
      stage,
    });
  }
});

// Public download route (non-expiring URL)
app.get("/download/:fileName", async (req, res) => {
  try {
    const fileName = req.params.fileName;

    console.log("Downloading file:", fileName);

    // Get public URL from Supabase
    const { data } = supabase.storage
      .from(BUCKET_NAME)
      .getPublicUrl(fileName, {
        download: true,
      });

    if (!data?.publicUrl) {
      return res.status(404).json({
        error: "Download URL unavailable",
      });
    }

    // Redirect to Supabase download URL
    return res.redirect(302, data.publicUrl);
  } catch (err) {
    console.error("Download Error:", err);

    return res.status(500).json({
      error: "Failed to fetch file from Supabase",
    });
  }
});

// Health check route
app.get("/", (req, res) => {
  return res.status(200).json({
    message: "Server is running successfully",
    storage: "Supabase",
  });
});

// Multer error handling
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    return res.status(400).json({
      error: err.message,
    });
  }

  console.error("Server Error:", err);

  return res.status(500).json({
    error: "Internal Server Error",
  });
});

// Start server
app.listen(PORT, () => {
  console.log(`Server running at ${SERVER_DOMAIN}`);
  console.log(`Supabase Bucket: ${BUCKET_NAME}`);
});
