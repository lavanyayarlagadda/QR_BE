require("dotenv").config();
const express = require("express");
const multer = require("multer");
const QRCode = require("qrcode");
const cors = require("cors");
const {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
} = require("@aws-sdk/client-s3");

const app = express();
const PORT = process.env.PORT || 5000;

// Allow frontend
app.use(cors({
  origin: "*", // change to your frontend domain in production
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["Content-Type"],
}));
app.use(express.json());

// Check env
if (!process.env.AWS_BUCKET_NAME || !process.env.AWS_ACCESS_KEY_ID || !process.env.AWS_SECRET_ACCESS_KEY || !process.env.AWS_REGION) {
  console.error("❌ Missing AWS credentials or bucket info in .env");
  process.exit(1);
}

// AWS S3 client
const s3 = new S3Client({
  region: process.env.AWS_REGION,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
});

// Multer in-memory storage
const storage = multer.memoryStorage();
const upload = multer({ storage });

// Your domain (for generating URLs)
const SERVER_DOMAIN = process.env.SERVER_DOMAIN || `http://localhost:${PORT}`;

// Upload PDF to S3
app.post("/upload", upload.single("pdf"), async (req, res) => {
  let stage = "File validation";

  try {
    if (!req.file) {
      return res.status(400).json({
        error: "No file uploaded",
      });
    }

    console.log("File Name:", req.file.originalname);
    console.log("File Size:", req.file.size);
    console.log("File Type:", req.file.mimetype);
    console.log("AWS Bucket:", process.env.AWS_BUCKET_NAME);
    console.log("AWS Region:", process.env.AWS_REGION);

    const fileName = `${Date.now()}-${req.file.originalname}`;

    const params = {
      Bucket: process.env.AWS_BUCKET_NAME,
      Key: fileName,
      Body: req.file.buffer,
      ContentType: req.file.mimetype,
    };

    stage = "S3 Upload";
    console.log("Uploading file to S3...");

    const result = await s3.send(
      new PutObjectCommand(params)
    );

    console.log("S3 Upload Successful:", result);

    stage = "URL Generation";

    const fileUrl = `${SERVER_DOMAIN}/download/${encodeURIComponent(fileName)}`;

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
    console.error("Error Metadata:", err.$metadata);

    return res.status(500).json({
      error: "File upload process failed",
      stage,
    });
  }
});

// Proxy download route (non-expiring)
app.get("/download/:fileName", async (req, res) => {
  try {
    const fileName = decodeURIComponent(req.params.fileName);

    const command = new GetObjectCommand({
      Bucket: process.env.AWS_BUCKET_NAME,
      Key: fileName,
    });

    const s3Object = await s3.send(command);

    // Stream S3 file to client
    res.setHeader("Content-Type", s3Object.ContentType);
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    s3Object.Body.pipe(res);
  } catch (err) {
    console.error("Download Error:", err);
    res.status(500).json({ error: "Failed to fetch file from S3" });
  }
});

app.listen(PORT, () => {
  console.log(`🚀 Server running at ${SERVER_DOMAIN}`);
});
