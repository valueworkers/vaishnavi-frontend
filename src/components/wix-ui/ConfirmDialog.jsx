import { FiLoader } from 'react-icons/fi'
import Modal from './Modal'
import { btnDanger, btnSecondary } from '../../utils/ui'

export default function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title = 'Confirm',
  message,
  confirmLabel = 'Delete',
  loading = false,
}) {
  return (
    <Modal
      open={open}
      onClose={() => !loading && onClose?.()}
      title={title}
      size="default"
      footer={
        <>
          <button type="button" disabled={loading} onClick={onClose} className={btnSecondary}>
            Cancel
          </button>
          <button type="button" disabled={loading} onClick={onConfirm} className={btnDanger}>
            {loading ? <FiLoader className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {loading ? 'Working…' : confirmLabel}
          </button>
        </>
      }
    >
      <p className="text-sm text-slate-600 whitespace-pre-line">{message}</p>
    </Modal>
  )
}
