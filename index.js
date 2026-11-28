const express = require("express");
const compression = require("compression");
require("dotenv").config();
const compression = require("compression");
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
app.use(compression());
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
