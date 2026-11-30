const util = require("util");
util.isArray = Array.isArray;
const express = require("express");
const compression = require("compression");
require("dotenv").config();
const bodyParser = require("body-parser");
const methodOverride = require("method-override");
const cookieParser = require("cookie-parser");
const session = require("express-session");
const flash = require("express-flash");
const routeApi = require("./routes/api/index.route");
const routeOwner = require("./routes/owner/index.route");
const routeAdmin = require("./routes/admin/index.route");

const database = require("./config/database");
database.connect();

const app = express();
const port = process.env.PORT;

app.use(compression());
app.use(methodOverride("_method"));

app.use(bodyParser.urlencoded({ extended: false }));
app.use(bodyParser.json());

app.set("views", "./views");
app.set("view engine", "pug");

//Flash
app.use(cookieParser("GEIWGEPQINGEQP"));
app.use(
  session({
    secret: "GEIWGEPQINGEQP",
    resave: false,
    saveUninitialized: true,
    cookie: { maxAge: 60000 },
  }),
);
app.use(flash());
//End Flash

app.use(
  express.static(`${__dirname}/public`, {
    maxAge: "7d",
    etag: true,
    setHeaders(res, filePath) {
      if (filePath.endsWith(".css") || filePath.endsWith(".js")) {
        res.setHeader("Cache-Control", "no-cache");
      }
    },
  }),
);

app.get("/", (req, res) => {
  res.json({
    name: "SportZone",
    userClient: "android",
    api: "/api/v1",
  });
});

app.use("/api/v1", routeApi);
routeOwner(app);
routeAdmin(app);

app.listen(port, () => {
  console.log(`app listening on port ${port}`);
});

// Background housekeeping: release expired 15-min holds (with VNPay QueryDR check) & complete past bookings
const slotService = require("./services/app/slot.service");
const RECONCILE_INTERVAL_MS = 2 * 60 * 1000;
setInterval(async () => {
  try {
    await slotService.expireStablePending();
    await slotService.completePastBookings();
  } catch (error) {
    console.error("Background booking reconcile error:", error.message);
  }
}, RECONCILE_INTERVAL_MS).unref();
