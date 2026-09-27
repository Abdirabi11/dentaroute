import type { DefaultSession } from "next-auth";
import type { UserRole } from "@prisma/client";

declare module "next-auth" {
  interface User {
    role: UserRole;
    isDoctor: boolean;
  }

  interface Session {
    user: {
      id: string;
      role: UserRole;
      /** Can open the doctor's review stack (/doctor). */
      isDoctor: boolean;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id: string;
    role: UserRole;
    isDoctor?: boolean;
  }
}
