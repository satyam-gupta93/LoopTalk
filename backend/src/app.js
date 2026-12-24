import express from "express";
import {createServer} from "http"
import dotenv from "dotenv"
import { Server } from "socket.io";
import mongoose from "mongoose";
import cors from "cors";
import cookieParser from "cookie-parser";
import connectTosocket from "./controllers/socketManger.js";
import UserRouter from "./routes/userRoutes.js";
import MeetingRouter from "./routes/meetingRoutes.js";

// load env
dotenv.config();

//Initialize
const app = express();

// Session cookies require credentialed CORS, which can't use a wildcard
// origin. CLIENT_ORIGIN is a comma-separated list of allowed frontends.
const allowedOrigins = (process.env.CLIENT_ORIGIN || "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

// middleware
app.set("trust proxy", 1);
app.use(cors({
    origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
            return callback(null, true);
        }
        return callback(null, false);
    },
    credentials: true,
}));
app.use(cookieParser());
app.use(express.json({limit:"3mb"}));
app.use(express.urlencoded({limit:"40kb",extended:"true"}));

//attach Socket.IO
const server = createServer(app);
const io = connectTosocket(server);



app.get("/home",(req,res)=>{
    return res.json({"hello":"world"})
})
app.use("/api/user",UserRouter)
app.use("/api/meetings",MeetingRouter)

const start = async() =>{

    const connectionDB = await mongoose.connect(process.env.MONGO_URI);
    console.log(`connection db Host :${connectionDB.connection.host}`);
    
    const PORT = process.env.PORT || 8000;
    server.listen(PORT,()=>{
        console.log("Running on Port 8000")
    })
}

start();

