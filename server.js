const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || "0.0.0.0";

// Two ways to run the same app:
//   DATABASE_URL set  -> local Docker mode: Express owns sessions, Postgres owns the rules
//   otherwise         -> AWS Amplify Gen 3: managed Postgres, auth server and Data API
const local = Boolean(process.env.DATABASE_URL);
const apiRouter = require(local ? "./routes/local-backend" : "./routes/api");

app.use(express.json());
app.use("/api", apiRouter);
app.use(express.static(path.join(__dirname, "public")));

// SPA-style fallback to index.html for any non-API route
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, HOST, () => {
  console.log(`📷 Camera Store running at http://localhost:${PORT} (${local ? "local Postgres" : "Amplify Gen 3"} mode)`);
});

module.exports = app;
