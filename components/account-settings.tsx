import {Card,Field,Badge} from "./ui";
import {SubmitButton} from "./client-widgets";
import {PasswordInput} from "./password-input";
import {ROLE_LABEL,ROLE_DESCRIPTION,hasPermission,type UserRole,type Permission} from "@/lib/permissions";
import {saveOwnProfile,changeOwnPassword,signOutEverywhere} from "@/app/(app)/settings/account/actions";
import {logout} from "@/app/(app)/actions";

const CAPABILITIES:{permission:Permission;label:string}[]=[
  {permission:"manage_team",label:"Invite and manage team members"},
  {permission:"manage_settings",label:"Change agency settings and integrations"},
  {permission:"manage_clients",label:"Add, edit and remove clients"},
  {permission:"edit_content",label:"Create and edit content, rewrites and tasks"},
  {permission:"publish_content",label:"Publish to live sites and social accounts"},
  {permission:"send_reports",label:"Send reports to clients"},
  {permission:"run_automation",label:"Run automation jobs"},
  {permission:"delete_content",label:"Delete saved work"},
  {permission:"sync_data",label:"Sync data from connected accounts"},
  {permission:"generate_reports",label:"Prepare reports"},
];

export function AccountSettings({user}:{user:{name:string;email:string;role:UserRole}}){
  return <div className="account-settings">
    <Card id="settings-account" title="Profile" actions={<Badge tone="indigo">{ROLE_LABEL[user.role]}</Badge>}>
      <form action={saveOwnProfile} className="grid gap-4 md:grid-cols-2">
        <Field label="Your name" hint="As your team should see it."><input name="name" required maxLength={120} defaultValue={user.name} className="input" autoComplete="name"/></Field>
        <Field label="Sign-in email" hint="This is your login. Ask an owner to change it."><input readOnly value={user.email} className="input"/></Field>
        <div className="md:col-span-2"><SubmitButton permission="edit_profile" className="btn-primary">Save profile</SubmitButton></div>
      </form>
    </Card>

    <Card id="settings-security" title="Password">
      <form action={changeOwnPassword} className="grid max-w-xl gap-4">
        <Field label="Current password" hint="The one you sign in with now."><PasswordInput name="current" required autoComplete="current-password"/></Field>
        <Field label="New password" hint="12 to 72 characters."><PasswordInput name="password" required minLength={12} maxLength={72} autoComplete="new-password"/></Field>
        <Field label="Confirm new password" hint="Type the new password again."><PasswordInput name="confirm" required minLength={12} maxLength={72} autoComplete="new-password"/></Field>
        <div><SubmitButton permission="edit_profile" className="btn-primary" pendingText="Changing password…">Change password</SubmitButton></div>
      </form>
    </Card>

    <Card id="settings-access" title="Your access">
      <p className="mb-4 text-sm text-slate-600">{ROLE_DESCRIPTION[user.role]} Roles apply across all clients.</p>
      <ul className="account-capabilities">
        {CAPABILITIES.map(c=>{const ok=hasPermission(user.role,c.permission);return <li key={c.permission} className={ok?"yes":"no"}><span aria-hidden>{ok?"✓":"–"}</span>{c.label}<span className="sr-only">{ok?" (allowed)":" (not allowed)"}</span></li>;})}
      </ul>
    </Card>

    <Card id="settings-sessions" title="Sessions">
      <p className="mb-4 text-sm text-slate-600">Signed in as <strong>{user.email}</strong>. If you used a shared computer or think someone else has your login, sign out of every device. You will stay signed in here.</p>
      <div className="flex flex-wrap gap-2">
        <form action={signOutEverywhere}><SubmitButton permission="edit_profile" className="btn" confirm="Sign out of all other devices?" pendingText="Signing out…">Sign out other devices</SubmitButton></form>
        <form action={logout}><SubmitButton permission="edit_profile" className="btn">Sign out</SubmitButton></form>
      </div>
    </Card>
  </div>;
}
