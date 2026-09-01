require("dotenv").config();
const express = require("express");
const bodyParser = require("body-parser");
const app = express();

// route imports
const userRoute = require("./routes/user");
const projectRoute = require("./routes/project");
const actionRoute = require("./routes/action");
const userActionRoute = require("./routes/userAction");
const postRoute = require("./routes/post");
const commentsRoute = require("./routes/comments");
const cronJobRoute = require("./routes/cronjob");
const messageRoute = require("./routes/message");
const metaRoute = require("./routes/meta");

// middleware to use everywhere
app.use(bodyParser.json());

// route mounts
app.use("/user", userRoute);
app.use("/project", projectRoute);
app.use("/action", actionRoute);
app.use("/userAction", userActionRoute);
app.use("/post", postRoute);
app.use("/comments", commentsRoute);
app.use("/cronjob", cronJobRoute);
app.use("/message", messageRoute);
app.use("/meta", metaRoute);

// Listen on pc port
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on PORT ${PORT}`));
