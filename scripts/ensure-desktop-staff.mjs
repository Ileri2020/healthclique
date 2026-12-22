import nextEnv from "@next/env";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const staff = {
  id: "000000000000000000000001",
  name: "HealthClique Desktop Staff",
  email: "desktop.staff@healthclique.local",
};
const password = process.env.DESKTOP_STAFF_PASSWORD;

if (!process.env.MONGODB_URL) {
  throw new Error("MONGODB_URL must be configured before ensuring the desktop staff user.");
}
if (password && password.length < 12) {
  throw new Error("DESKTOP_STAFF_PASSWORD must be at least 12 characters.");
}

const prisma = new PrismaClient();

try {
  const [userWithId, userWithEmail] = await Promise.all([
    prisma.user.findUnique({ where: { id: staff.id }, select: { id: true, email: true } }),
    prisma.user.findUnique({ where: { email: staff.email }, select: { id: true, email: true } }),
  ]);

  if (userWithId && userWithId.email !== staff.email) {
    throw new Error("The desktop staff ID is already assigned to a different email; no changes were made.");
  }
  if (userWithEmail && userWithEmail.id !== staff.id) {
    throw new Error("The desktop staff email already uses a different ID; no changes were made.");
  }

  const passwordHash = password ? await bcrypt.hash(password, 12) : null;
  const user = await prisma.user.upsert({
    where: { id: staff.id },
    create: {
      ...staff,
      role: "staff",
      ...(passwordHash ? { password: passwordHash } : {}),
    },
    update: {
      name: staff.name,
      role: "staff",
      ...(passwordHash ? { password: passwordHash } : {}),
    },
    select: { id: true, email: true, role: true },
  });

  console.log(`Ensured desktop staff user ${user.email} (${user.id}, role: ${user.role}).`);
  if (!passwordHash)
    console.log("No password was set; this user is available to the desktop local session only.");
} finally {
  await prisma.$disconnect();
}
