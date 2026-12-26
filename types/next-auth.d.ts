import NextAuth from "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: number;
      name?: string | null;
      image?: string | null;
      role: "owner" | "carpenter";
      organizationId: number;
      permissionKeys: string[];
    };
  }
  interface User {
    id: number;
    role: "owner" | "carpenter";
    organizationId: number;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id: number;
    role: "owner" | "carpenter";
    organizationId: number;
    permissionKeys: string[];
  }
}
