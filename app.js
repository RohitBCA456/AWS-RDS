import express from "express";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import crypto from "crypto";
import dotenv from "dotenv";
import mysql from "mysql2/promise";
import AWS from "aws-sdk";
import multer, { memoryStorage } from "multer";
import fs from "fs";
import path from "path";

dotenv.config({ path: "./.env" });
const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
});

let connection;

async function initDB() {
  try {
    connection = await mysql.createConnection({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT) || 3306,
      database: process.env.DB_NAME || "mysql",
      user: "admin",
      password: process.env.DB_PASSWORD,
      ssl: {
        rejectUnauthorized: false,
        ca: fs.readFileSync("./global-bundle.pem"),
      },
    });

    const [rows] = await connection.execute("SELECT VERSION() AS v");
    console.log("Connected to MySQL Version:", rows[0].v);
  } catch (error) {
    console.error("Database connection error:", error);
    process.exit(1);
  }
}

initDB();

const s3Client = new S3Client({ region: process.env.AWS_REGION });

app.post(
  "/api/users/register",
  upload.single("profile_pic"),
  async (req, res) => {
    try {
      const { learner_id, learner_name } = req.body;
      const profile_pic = req.file;
      const uniqueID = crypto.randomUUID();
      const fileExtension = path.extname(profile_pic.originalname);

      if (!learner_id || !learner_name || !profile_pic) {
        return res.status(400).json({
          success: false,
          message:
            "Required fields (learner_id, learner_name, profile_pic) are missing",
        });
      }

      const fileKey = `profile/users/${learner_id}/${uniqueID}${fileExtension}`;
      const s3Command = new PutObjectCommand({
        Bucket: process.env.BUCKET_NAME,
        Key: fileKey,
        Body: profile_pic.buffer,
        ContentType: profile_pic.mimetype,
      });

      await s3Client.send(s3Command);
      const profile_url = `https://${process.env.BUCKET_NAME}.s3.${process.env.AWS_REGION}.amazonaws.com/${fileKey}`;

      const query = `INSERT INTO learners (learner_id, learner_name, profile_pic) VALUES (?, ?, ?)`;
      const [result] = await connection.execute(query, [
        learner_id,
        learner_name,
        profile_url,
      ]);

      return res.status(201).json({
        success: true,
        message: "user created successfully with profile",
        data: {
          learner_id,
          learner_name,
          profile_url,
          affectedRows: result.affectedRows,
        },
      });
    } catch (error) {
      console.error("Error during registration:", error);
      return res.status(500).json({
        success: false,
        message: "Server error during registration",
        error: error.message,
      });
    }
  },
);

export { app };

// app.post("/api/upload/initiate", async (req, res) => {
//   console.log(JSON.stringify(req.body));

//   const userId = "user_123";
//   const { contentType, fileExtension } = req.body;

//   const uniqueId = crypto.randomUUID();
//   const s3Key = `uploads/users/${userId}/${uniqueId}.${fileExtension}`;

//   try {
//     const commmand = new PutObjectCommand({
//       Bucket: "aws-static-dem-d",
//       Key: s3Key,
//       ContentType: contentType,
//     });

//     const presignedURL = await getSignedUrl(s3Client, commmand, {
//       expiresIn: 900,
//     });

//     res.json({
//       uploadURL: presignedURL,
//       s3Key: s3Key,
//     });
//   } catch (error) {
//     res.status(500).json({ error: "Failed to generate upload URL" });
//   }
// });
