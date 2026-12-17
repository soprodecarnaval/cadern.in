import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { FirebaseError } from "firebase/app";
import {
  applyActionCode,
  checkActionCode,
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  GoogleAuthProvider,
  linkWithCredential,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword as firebaseUpdatePassword,
  updateProfile,
  verifyPasswordResetCode,
  type User,
} from "firebase/auth";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { httpsCallable } from "firebase/functions";
import { auth, functions, storage } from "./firebase";
import { FEATURE_FLAG_CUSTOM_AUTH_EMAIL } from "./featureFlags";
import { GoogleLinkRequiredError } from "./lib/googleLinkRequiredError";

type AuthEmailRequest = { kind: "reset"; email: string } | { kind: "verify" };
const sendAuthEmail = httpsCallable<AuthEmailRequest, null>(functions, "sendAuthEmail");

function sendVerification(user: User) {
  return FEATURE_FLAG_CUSTOM_AUTH_EMAIL
    ? sendAuthEmail({ kind: "verify" })
    : sendEmailVerification(user);
}

interface AuthContextValue {
  currentUser: User | null;
  pendingUser: User | null;
  authReady: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  /** Checks a reset link's code and returns the account's email. */
  verifyResetCode: (code: string) => Promise<string>;
  confirmNewPassword: (code: string, password: string) => Promise<void>;
  /** Applies an email confirmation link's code and returns the email. */
  confirmEmail: (code: string) => Promise<string>;
  register: (
    email: string,
    password: string,
    displayName: string,
  ) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshVerificationStatus: () => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  updateDisplayName: (name: string) => Promise<void>;
  updateAvatar: (blob: Blob) => Promise<void>;
  changePassword: (current: string, newPass: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  // A signed-in Firebase user whose email isn't verified yet is not
  // considered logged in: currentUser stays null, and the raw user sits in
  // pendingUser so the UI can show a "verify your email" screen with resend.
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [pendingUser, setPendingUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user && !user.emailVerified) {
        setCurrentUser(null);
        setPendingUser(user);
      } else {
        setCurrentUser(user);
        setPendingUser(null);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const login = async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email, password);
  };

  const logout = async () => {
    await signOut(auth);
  };

  const resetPassword = async (email: string) => {
    if (FEATURE_FLAG_CUSTOM_AUTH_EMAIL) {
      await sendAuthEmail({ kind: "reset", email });
    } else {
      await sendPasswordResetEmail(auth, email);
    }
  };

  const verifyResetCode = (code: string) =>
    verifyPasswordResetCode(auth, code);

  const confirmNewPassword = async (code: string, password: string) => {
    await confirmPasswordReset(auth, code, password);
  };

  const confirmEmail = async (code: string) => {
    const info = await checkActionCode(auth, code);
    await applyActionCode(auth, code);
    // Signed in as that account in this browser: let it in right away.
    if (auth.currentUser && auth.currentUser.email === info.data.email) {
      await refreshVerificationStatus();
    }
    return info.data.email ?? "";
  };

  const register = async (
    email: string,
    password: string,
    displayName: string,
  ) => {
    const { user } = await createUserWithEmailAndPassword(
      auth,
      email,
      password,
    );
    await updateProfile(user, { displayName });
    setPendingUser({ ...user });
    await sendVerification(user);
  };

  const resendVerificationEmail = async () => {
    if (!pendingUser) {
      return;
    }
    await sendVerification(pendingUser);
  };

  const refreshVerificationStatus = async () => {
    if (!auth.currentUser) {
      return;
    }
    await auth.currentUser.reload();
    if (auth.currentUser.emailVerified) {
      setCurrentUser(auth.currentUser);
      setPendingUser(null);
    }
  };

  const signInWithGoogle = async () => {
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (err) {
      if (
        err instanceof FirebaseError &&
        err.code === "auth/account-exists-with-different-credential"
      ) {
        const pendingCredential = GoogleAuthProvider.credentialFromError(err);
        const email = err.customData?.email as string | undefined;
        if (pendingCredential && email) {
          throw new GoogleLinkRequiredError(email, async (password) => {
            const { user } = await signInWithEmailAndPassword(
              auth,
              email,
              password,
            );
            await linkWithCredential(user, pendingCredential);
          });
        }
      }
      throw err;
    }
  };

  const updateDisplayName = async (name: string) => {
    await updateProfile(auth.currentUser!, { displayName: name });
    setCurrentUser({ ...auth.currentUser!, displayName: name });
  };

  const updateAvatar = async (blob: Blob) => {
    const storageRef = ref(storage, `avatars/${auth.currentUser!.uid}`);
    await uploadBytes(storageRef, blob);
    const photoURL = await getDownloadURL(storageRef);
    await updateProfile(auth.currentUser!, { photoURL });
    setCurrentUser({ ...auth.currentUser!, photoURL });
  };

  const changePassword = async (current: string, newPass: string) => {
    const credential = EmailAuthProvider.credential(
      auth.currentUser!.email!,
      current,
    );
    await reauthenticateWithCredential(auth.currentUser!, credential);
    await firebaseUpdatePassword(auth.currentUser!, newPass);
  };

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        pendingUser,
        authReady,
        login,
        logout,
        resetPassword,
        verifyResetCode,
        confirmNewPassword,
        confirmEmail,
        register,
        resendVerificationEmail,
        refreshVerificationStatus,
        signInWithGoogle,
        updateDisplayName,
        updateAvatar,
        changePassword,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return ctx;
}
