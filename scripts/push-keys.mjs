import { createECDH, randomBytes } from "node:crypto";

const vapid = createECDH("prime256v1");
vapid.generateKeys();
const privateKey = Buffer.concat([Buffer.alloc(32), vapid.getPrivateKey()]).subarray(-32);
console.log("VAPID_PUBLIC_KEY=" + vapid.getPublicKey().toString("base64url"));
console.log("VAPID_PRIVATE_KEY=" + privateKey.toString("base64url"));
console.log("SINTONIA_CRON_TOKEN=" + randomBytes(32).toString("hex"));
