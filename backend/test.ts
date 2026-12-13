
import { config } from "dotenv";
config({ path: "../frontend/.env.local" });
import { createSupabaseStore } from "./src/services/supabase-store";
const store = createSupabaseStore("production");
store.getUserProfileByEmail("ziosaputra0706@gmail.com").then(res => {
  console.log("Result:", res);
}).catch(console.error);

