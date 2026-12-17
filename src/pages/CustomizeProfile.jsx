import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FiCamera, FiUser, FiMail, FiPhone, FiMapPin, FiSave, FiEye, FiEyeOff, FiLoader } from 'react-icons/fi'
import { changePassword, getProfile, mirrorProfileIntoAuthUser, updateProfile } from '../api/profileApi'
import { tenantLogout } from '../api/tenantAuth'
import { compressFileForUpload } from '../utils/compressUploadFiles'

const DEFAULT_AVATAR =
  'https://ui-avatars.com/api/?name=Vaishnavi+Medicare&background=14b8a6&color=fff'

function parseNameParts(fullName = '') {
  const parts = fullName.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return { first_name: '', middle_name: '', last_name: '' }
  if (parts.length === 1) return { first_name: parts[0], middle_name: '', last_name: '' }
  if (parts.length === 2) return { first_name: parts[0], middle_name: '', last_name: parts[1] }
  return {
    first_name: parts[0],
    middle_name: parts.slice(1, -1).join(' '),
    last_name: parts[parts.length - 1],
  }
}

function friendlyError(error, fallback) {
  const data = error?.response?.data
  if (!data) return error?.message || fallback
  if (typeof data === 'string' && data.trim()) return data.trim()
  if (typeof data.detail === 'string') return data.detail
  if (typeof data.message === 'string') return data.message
  if (Array.isArray(data.new_password) && data.new_password[0]) return String(data.new_password[0])
  if (typeof data === 'object') {
    const key = Object.keys(data)[0]
    const val = data[key]
    if (Array.isArray(val) && val[0]) return String(val[0])
    if (typeof val === 'string') return val
  }
  return fallback
}

const CustomizeProfile = () => {
  const navigate = useNavigate()
  const [avatarUrl, setAvatarUrl] = useState(DEFAULT_AVATAR)
  const [selectedAvatarFile, setSelectedAvatarFile] = useState(null)
  const [compressingAvatar, setCompressingAvatar] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [status, setStatus] = useState({ type: '', message: '' })
  const [changePasswordStatus, setChangePasswordStatus] = useState({ type: '', message: '' })
  const [isChangingPassword, setIsChangingPassword] = useState(false)
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    address: '',
    instagram: '',
    twitter: '',
    linkedin: '',
  })
  const [passwordForm, setPasswordForm] = useState({
    oldPassword: '',
    newPassword: '',
    confirmPassword: '',
  })
  const [showPasswords, setShowPasswords] = useState({
    oldPassword: false,
    newPassword: false,
    confirmPassword: false,
  })

  const update = (key, value) => setForm((prev) => ({ ...prev, [key]: value }))

  useEffect(() => {
    const fetchProfile = async () => {
      try {
        if (!localStorage.getItem('access_token')) return
        const data = await getProfile()
        const user = data?.user || data || {}
        const fullName = [user.first_name, user.middle_name, user.last_name].filter(Boolean).join(' ')
        setForm({
          fullName: fullName || '',
          email: user.email || '',
          phone: user.mobile_number || '',
          address: user.address || '',
          instagram: data?.instagram || user.instagram || '',
          twitter: data?.twitter || user.twitter || '',
          linkedin: data?.linkedin || user.linkedin || '',
        })
        const avatarCandidate =
          data?.profile_pic ||
          user.profile_pic ||
          data?.avatar ||
          user.avatar ||
          data?.profile_picture ||
          user.profile_picture
        if (avatarCandidate) setAvatarUrl(avatarCandidate)
      } catch (error) {
        console.error('Error loading profile:', error)
      }
    }
    fetchProfile()
  }, [])

  const onAvatarChange = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setCompressingAvatar(true)
    setStatus({ type: '', message: '' })
    try {
      const result = await compressFileForUpload(file, { maxDimension: 1024 })
      const nextFile = result?.file || file
      setSelectedAvatarFile(nextFile)
      setAvatarUrl(URL.createObjectURL(nextFile))
    } catch (err) {
      console.error('Avatar compress failed:', err)
      setSelectedAvatarFile(file)
      setAvatarUrl(URL.createObjectURL(file))
    } finally {
      setCompressingAvatar(false)
    }
  }

  const handleSave = async () => {
    if (!localStorage.getItem('access_token')) {
      setStatus({ type: 'error', message: 'Please log in to update your profile.' })
      return
    }

    const { first_name, middle_name, last_name } = parseNameParts(form.fullName)
    const payload = {
      first_name,
      middle_name,
      last_name,
      email: form.email,
      mobile_number: form.phone,
      address: form.address,
      instagram: form.instagram,
      twitter: form.twitter,
      linkedin: form.linkedin,
    }

    try {
      setIsSaving(true)
      setStatus({ type: '', message: '' })
      const response = await updateProfile(payload, { profilePic: selectedAvatarFile || undefined })
      mirrorProfileIntoAuthUser(response, form)
      setSelectedAvatarFile(null)
      setStatus({ type: 'success', message: 'Profile updated successfully.' })
    } catch (error) {
      setStatus({
        type: 'error',
        message: friendlyError(error, 'Unable to save your profile. Please try again.'),
      })
    } finally {
      setIsSaving(false)
    }
  }

  const updatePasswordField = (key, value) =>
    setPasswordForm((prev) => ({ ...prev, [key]: value }))

  const handleChangePassword = async () => {
    if (!localStorage.getItem('access_token')) {
      setChangePasswordStatus({ type: 'error', message: 'Please log in to change your password.' })
      return
    }

    if (!passwordForm.oldPassword || !passwordForm.newPassword || !passwordForm.confirmPassword) {
      setChangePasswordStatus({ type: 'error', message: 'Please fill all password fields.' })
      return
    }

    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setChangePasswordStatus({
        type: 'error',
        message: 'New password and confirm password do not match.',
      })
      return
    }

    try {
      setIsChangingPassword(true)
      setChangePasswordStatus({ type: '', message: '' })
      await changePassword({
        old_password: passwordForm.oldPassword,
        new_password: passwordForm.newPassword,
      })
      setPasswordForm({ oldPassword: '', newPassword: '', confirmPassword: '' })
      setChangePasswordStatus({
        type: 'success',
        message: 'Password changed successfully. Logging out…',
      })
      await tenantLogout()
      navigate('/login', { replace: true })
    } catch (error) {
      setChangePasswordStatus({
        type: 'error',
        message: friendlyError(error, 'Unable to change password. Please try again.'),
      })
    } finally {
      setIsChangingPassword(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-slate-900">Customize Profile</h1>
          <p className="mt-1 text-slate-500">Update your personal information and profile picture</p>
        </div>

        <div className="rounded-3xl border border-slate-100 bg-white p-6 shadow-sm">
          <div className="flex flex-col gap-6 sm:flex-row">
            <div className="sm:w-1/3">
              <div className="relative mx-auto h-36 w-36 overflow-hidden rounded-full border border-slate-100 shadow-inner sm:mx-0">
                <img src={avatarUrl} alt="Profile" className="h-full w-full object-cover" />
                <label className="absolute bottom-2 right-2 cursor-pointer rounded-full bg-teal-600 p-2 text-white shadow-lg hover:bg-teal-700 focus-within:outline-none focus-within:ring-2 focus-within:ring-teal-500">
                  {compressingAvatar ? (
                    <FiLoader className="h-[18px] w-[18px] animate-spin" aria-hidden />
                  ) : (
                    <FiCamera className="h-[18px] w-[18px]" aria-hidden />
                  )}
                  <span className="sr-only">Upload profile photo</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={compressingAvatar || isSaving}
                    onChange={onAvatarChange}
                  />
                </label>
              </div>
              <p className="mt-2 text-center text-xs text-slate-500 sm:text-left">
                Photos are compressed to max 1024px before upload.
              </p>
            </div>

            <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2">
              <IconField
                id="profile-full-name"
                label="Full Name"
                icon={<FiUser className="text-slate-400" aria-hidden />}
                value={form.fullName}
                onChange={(v) => update('fullName', v)}
                placeholder="Your name"
              />
              <IconField
                id="profile-email"
                label="Email"
                type="email"
                icon={<FiMail className="text-slate-400" aria-hidden />}
                value={form.email}
                onChange={(v) => update('email', v)}
                placeholder="Email address"
              />
              <IconField
                id="profile-phone"
                label="Phone"
                type="tel"
                icon={<FiPhone className="text-slate-400" aria-hidden />}
                value={form.phone}
                onChange={(v) => update('phone', v)}
                placeholder="Phone number"
              />
              <IconField
                id="profile-address"
                label="Address"
                icon={<FiMapPin className="text-slate-400" aria-hidden />}
                value={form.address}
                onChange={(v) => update('address', v)}
                placeholder="Address"
              />
              <div>
                <label htmlFor="profile-instagram" className="mb-1 block text-sm font-medium text-slate-600">
                  Instagram
                </label>
                <input
                  id="profile-instagram"
                  value={form.instagram}
                  onChange={(e) => update('instagram', e.target.value)}
                  placeholder="@yourhandle"
                  className="w-full rounded-xl border border-slate-200 p-2.5 text-slate-900 outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <div>
                <label htmlFor="profile-twitter" className="mb-1 block text-sm font-medium text-slate-600">
                  Twitter
                </label>
                <input
                  id="profile-twitter"
                  value={form.twitter}
                  onChange={(e) => update('twitter', e.target.value)}
                  placeholder="@yourhandle"
                  className="w-full rounded-xl border border-slate-200 p-2.5 text-slate-900 outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="profile-linkedin" className="mb-1 block text-sm font-medium text-slate-600">
                  LinkedIn
                </label>
                <input
                  id="profile-linkedin"
                  value={form.linkedin}
                  onChange={(e) => update('linkedin', e.target.value)}
                  placeholder="Profile URL"
                  className="w-full rounded-xl border border-slate-200 p-2.5 text-slate-900 outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
            </div>
          </div>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            {status.message ? (
              <div
                role="status"
                className={`flex-1 rounded-2xl border px-4 py-3 text-sm ${
                  status.type === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-rose-200 bg-rose-50 text-rose-700'
                }`}
              >
                {status.message}
              </div>
            ) : (
              <div className="flex-1" />
            )}
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving || compressingAvatar}
              className="inline-flex items-center justify-center gap-2 rounded-full bg-teal-600 px-5 py-3 text-sm font-semibold text-white hover:bg-teal-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSaving ? <FiLoader className="h-4 w-4 animate-spin" aria-hidden /> : <FiSave className="h-4 w-4" aria-hidden />}
              {isSaving ? 'Saving…' : 'Save Profile'}
            </button>
          </div>

          <div className="mt-8 border-t border-slate-200 pt-6">
            <h2 className="text-lg font-semibold text-slate-900">Change Password</h2>
            <p className="mt-1 text-sm text-slate-500">
              After a successful change you will be signed out and sent to login.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <PasswordField
                id="old-password"
                label="Old Password"
                value={passwordForm.oldPassword}
                show={showPasswords.oldPassword}
                onToggle={() =>
                  setShowPasswords((prev) => ({ ...prev, oldPassword: !prev.oldPassword }))
                }
                onChange={(v) => updatePasswordField('oldPassword', v)}
                placeholder="Enter old password"
              />
              <PasswordField
                id="new-password"
                label="New Password"
                value={passwordForm.newPassword}
                show={showPasswords.newPassword}
                onToggle={() =>
                  setShowPasswords((prev) => ({ ...prev, newPassword: !prev.newPassword }))
                }
                onChange={(v) => updatePasswordField('newPassword', v)}
                placeholder="Enter new password"
              />
              <PasswordField
                id="confirm-password"
                label="Confirm Password"
                value={passwordForm.confirmPassword}
                show={showPasswords.confirmPassword}
                onToggle={() =>
                  setShowPasswords((prev) => ({
                    ...prev,
                    confirmPassword: !prev.confirmPassword,
                  }))
                }
                onChange={(v) => updatePasswordField('confirmPassword', v)}
                placeholder="Confirm new password"
              />
            </div>

            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              {changePasswordStatus.message ? (
                <div
                  role="status"
                  className={`flex-1 rounded-2xl border px-4 py-3 text-sm ${
                    changePasswordStatus.type === 'success'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-rose-200 bg-rose-50 text-rose-700'
                  }`}
                >
                  {changePasswordStatus.message}
                </div>
              ) : (
                <div className="flex-1" />
              )}
              <button
                type="button"
                onClick={handleChangePassword}
                disabled={isChangingPassword}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-teal-600 px-5 py-3 text-sm font-semibold text-white hover:bg-teal-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isChangingPassword ? <FiLoader className="h-4 w-4 animate-spin" aria-hidden /> : null}
                {isChangingPassword ? 'Changing…' : 'Change Password'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function IconField({ id, label, icon, value, onChange, placeholder, type = 'text' }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-slate-600">
        {label}
      </label>
      <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 focus-within:ring-2 focus-within:ring-teal-500">
        {icon}
        <input
          id={id}
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full p-2.5 text-slate-900 outline-none"
        />
      </div>
    </div>
  )
}

function PasswordField({ id, label, value, onChange, show, onToggle, placeholder }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-slate-600">
        {label}
      </label>
      <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 focus-within:ring-2 focus-within:ring-teal-500">
        <input
          id={id}
          type={show ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full p-2.5 text-slate-900 outline-none"
          autoComplete="new-password"
        />
        <button
          type="button"
          onClick={onToggle}
          className="text-slate-500 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
          aria-label={show ? `Hide ${label}` : `Show ${label}`}
        >
          {show ? <FiEyeOff /> : <FiEye />}
        </button>
      </div>
    </div>
  )
}

export default CustomizeProfile
