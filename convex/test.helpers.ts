// Shared by the Convex tests. The double dot keeps it out of the deployed functions.
import { convexTest } from "convex-test";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { modules } from "./test.setup";

export async function signIn(t: ReturnType<typeof convexTest>, email: string, verified = true) {
  const as = t.withIdentity({
    tokenIdentifier: `test|${email}`,
    subject: email,
    email,
    emailVerified: verified,
    name: email,
  });
  await as.mutation(api.users.updateCurrentUser, {});
  return as;
}

export async function setUpBusiness() {
  const t = convexTest(schema, modules);
  const owner = await signIn(t, "owner@example.com");
  await owner.mutation(api.session.setup, {
    businessName: "Test Wash",
    ownerName: "Olive Owner",
    branchName: "Main",
    branchCode: "MN",
  });
  const session = await owner.query(api.session.get, {});
  if (session.status !== "active") throw new Error("setup failed");
  const mainBranch = session.branches[0]._id;
  const otherBranch = await owner.mutation(api.admin.branches.save, {
    name: "West",
    code: "WS",
    active: true,
  });
  const roles = await owner.query(api.staff.roles.list, {});
  const roleId = (name: string): Id<"roles"> => {
    const role = roles.find((r) => r.name === name);
    if (!role) throw new Error(`missing role ${name}`);
    return role._id;
  };
  const hire = async (role: string, email: string, branchId = mainBranch) => {
    const employeeId = await owner.mutation(api.staff.employees.create, {
      employee: { fullName: email, email, roleId: roleId(role), branchId, status: "active" },
    });
    const as = await signIn(t, email);
    await as.mutation(api.session.acceptInvite, {});
    return Object.assign(as, { employeeId });
  };
  return { t, owner, mainBranch, otherBranch, roleId, hire };
}
