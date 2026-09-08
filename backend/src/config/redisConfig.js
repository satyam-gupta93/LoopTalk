import Redis from "ioredis";
import { createAdapter } from "@socket.io/redis-adapter";

let redisClient = null;
let isRedisConnected = false;

/**
 * Initialize Redis Pub/Sub Adapter for Socket.IO
 * and establish shared state client
 */
export const initRedisAdapter = async (io) => {
  const redisUrl = process.env.REDIS_URL || "redis://localhost:6379";

  try {
    const pubClient = new Redis(redisUrl, {
      maxRetriesPerRequest: 3,
      retryStrategy(times) {
        if (times > 5) return null; // Stop retrying after 5 attempts
        return Math.min(times * 200, 2000);
      }
    });

    const subClient = pubClient.duplicate();
    redisClient = pubClient.duplicate();

    // Catch connection errors gracefully
    pubClient.on("error", (err) => console.warn(`[Redis Pub Error] ${err.message}`));
    subClient.on("error", (err) => console.warn(`[Redis Sub Error] ${err.message}`));
    redisClient.on("error", (err) => console.warn(`[Redis State Error] ${err.message}`));

    // Wait for all 3 clients to be ready
    await Promise.all([
      new Promise((resolve, reject) => {
        pubClient.once("ready", resolve);
        pubClient.once("error", reject);
      }),
      new Promise((resolve, reject) => {
        subClient.once("ready", resolve);
        subClient.once("error", reject);
      }),
      new Promise((resolve, reject) => {
        redisClient.once("ready", resolve);
        redisClient.once("error", reject);
      })
    ]);

    // Attach adapter to Socket.IO
    io.adapter(createAdapter(pubClient, subClient));
    isRedisConnected = true;

    console.log(`=======================================================`);
    console.log(`✅ [Redis] Pub/Sub Adapter & State Engine CONNECTED!`);
    console.log(`🌐 Redis Endpoint: ${redisUrl}`);
    console.log(`=======================================================`);

    return { pubClient, subClient, redisClient };
  } catch (error) {
    isRedisConnected = false;
    console.warn(`⚠️ [Redis] Could not connect to Redis (${error.message}).`);
    console.warn(`⚠️ [Redis] Falling back to local in-memory mode.`);
    return null;
  }
};

/**
 * Shared Room State Helpers (Hashes, Lists, and TTLs)
 */
export const addParticipantToRedis = async (roomPath, socketId, username) => {
  if (!isRedisConnected || !redisClient) return;
  try {
    await redisClient.hset(`room:${roomPath}:participants`, socketId, username || "Anonymous");
    await redisClient.expire(`room:${roomPath}:participants`, 7200); // 2 hours TTL
  } catch (e) {
    console.warn(`[Redis hset error] ${e.message}`);
  }
};

export const removeParticipantFromRedis = async (roomPath, socketId) => {
  if (!isRedisConnected || !redisClient) return;
  try {
    await redisClient.hdel(`room:${roomPath}:participants`, socketId);
    const count = await redisClient.hlen(`room:${roomPath}:participants`);
    if (count === 0) {
      await redisClient.del(`room:${roomPath}:participants`);
      await redisClient.del(`room:${roomPath}:messages`);
      console.log(`[Redis] Room "${roomPath}" emptied and cleaned up.`);
    }
  } catch (e) {
    console.warn(`[Redis hdel error] ${e.message}`);
  }
};

export const getParticipantsFromRedis = async (roomPath) => {
  if (!isRedisConnected || !redisClient) return {};
  try {
    return await redisClient.hgetall(`room:${roomPath}:participants`);
  } catch (e) {
    console.warn(`[Redis hgetall error] ${e.message}`);
    return {};
  }
};

export const addMessageToRedis = async (roomPath, messageObj) => {
  if (!isRedisConnected || !redisClient) return;
  try {
    await redisClient.rpush(`room:${roomPath}:messages`, JSON.stringify(messageObj));
    await redisClient.expire(`room:${roomPath}:messages`, 7200); // 2 hours TTL
  } catch (e) {
    console.warn(`[Redis rpush error] ${e.message}`);
  }
};

export const getMessagesFromRedis = async (roomPath) => {
  if (!isRedisConnected || !redisClient) return [];
  try {
    const raw = await redisClient.lrange(`room:${roomPath}:messages`, 0, -1);
    return raw.map((item) => JSON.parse(item));
  } catch (e) {
    console.warn(`[Redis lrange error] ${e.message}`);
    return [];
  }
};
