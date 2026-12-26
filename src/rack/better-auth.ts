import type { CrudAuthorizationOptions, CrudOperation } from "./types/authorization.ts";

type Statements = Readonly<Record<string, readonly string[]>>;

/** Keep the resource and its action names paired when sharing a policy across mounts. */
export type RackAccessPolicy<S extends Statements> = {
  [R in keyof S & string]: {
    resource: R;
    actions: Partial<Record<CrudOperation, S[R][number]>>;
  };
}[keyof S & string];

interface AdminAuth {
  api: {
    getSession(input: { headers: Headers }): Promise<{ user: { id: string } } | null>;
    userHasPermission(input: {
      body: { userId: string; permissions: Record<string, string[]> };
    }): Promise<{ success: boolean }>;
  };
}

type PermissionBody<A extends AdminAuth> =
  NonNullable<Parameters<A["api"]["userHasPermission"]>[0]> extends { body: infer B }
    ? B extends { permissions: infer P } ? P : never
    : never;

type AdminStatements<A extends AdminAuth> = {
  [R in keyof PermissionBody<A> & string]: Extract<NonNullable<PermissionBody<A>[R]>, readonly string[]>;
};

const operations = ["list", "detail", "create", "replace", "update", "delete"] as const;

/** Resolve CRUD grants through the configured Better Auth Admin instance. */
export function useBetterAuth<A extends AdminAuth>(
  options: { auth: A } & RackAccessPolicy<AdminStatements<NoInfer<A>>>,
): CrudAuthorizationOptions {
  const { auth, actions, resource } = options;
  if (
    typeof auth?.api?.getSession !== "function" ||
    typeof auth.api.userHasPermission !== "function"
  ) {
    throw new TypeError("useBetterAuth requires a Better Auth instance with the Admin plugin");
  }
  if (typeof resource !== "string" || resource.trim() === "") {
    throw new TypeError("Better Auth resource must have a name");
  }
  if (typeof actions !== "object" || actions === null) {
    throw new TypeError("Better Auth actions must be an object");
  }

  const mapped: Partial<Record<CrudOperation, string>> = actions;
  const rules: CrudAuthorizationOptions = {
    list: false,
    detail: false,
    create: false,
    replace: false,
    update: false,
    delete: false,
  };
  for (const operation of operations) {
    const action = mapped[operation];
    if (action === undefined) continue;
    if (typeof action !== "string" || action.trim() === "") {
      throw new TypeError(`Better Auth action for ${operation} must have a name`);
    }
    rules[operation] = async ({ request }) => {
      const session = await auth.api.getSession({ headers: request.headers });
      if (!session) return false;
      const decision = await auth.api.userHasPermission({
        body: { userId: session.user.id, permissions: { [resource]: [action] } },
      });
      return decision.success === true;
    };
  }
  return rules;
}
