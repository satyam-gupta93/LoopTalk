import mongoose, { Schema } from "mongoose";

const userSchema = new Schema({
    name : {type:String,required:true,trim:true},
    username : {type:String,required:true,unique:true,trim:true},
    // Required at sign-up (enforced in the register controller). The partial
    // unique index only applies to documents that actually have an email,
    // so legacy users created before email existed keep working.
    email : {
        type:String,
        trim:true,
        lowercase:true,
        // Mongoose ignores partialFilterExpression outside `index`.
        index: { unique: true, partialFilterExpression: { email: { $type: "string" } } }
    },
    emailVerified : {type:Boolean,default:false},
    // Pending new email awaiting verification (Task 4.3); active email stays unchanged until verified.
    pendingEmail : {type:String,trim:true,lowercase:true,default:null},
    // Optional for provider-created accounts (Task 3.2); can be set later (Task 3.5).
    password:{type:String,default:null},
    avatar : {type:String,default:null},
    // Google account ID ("sub") linked to this user (Feature 3).
    googleId : {
        type:String,
        index: { unique: true, partialFilterExpression: { googleId: { $type: "string" } } }
    },
    // Meeting defaults applied on the pre-join screen (Task 4.7 / Feature 11).
    meetingPreferences : {
        defaultDisplayName: { type: String, trim: true, default: "" },
        joinMuted: { type: Boolean, default: false },
        joinCameraOff: { type: Boolean, default: false },
    },
})

const User = mongoose.model("User",userSchema);

export {User};