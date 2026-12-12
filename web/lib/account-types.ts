export type AccountSession = {
  sub: string;
  email: string;
  name: string;
  address: string | null;
  provider: "cognito" | "desk" | "guest";
};

export type AccountView = {
  session: AccountSession | null;
  cognito: boolean;
};
