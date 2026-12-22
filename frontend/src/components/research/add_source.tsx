import React, { useState } from 'react';
import { FileUp, Link, Video, FileText, HardDrive, X } from 'lucide-react';
import { useFieldArray, useForm } from 'react-hook-form';
import * as zod from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

interface AddSourceProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: any) => void;
}

const sourceTypes = [
  {
    id: 'upload_files',
    title: 'Upload Files',
    description: 'PDF, DOCX, TXT, CSV, Parquet up to 100MB',
    icon: FileUp,
    color: '#8b5cf6',
  },
  {
    id: 'website_url',
    title: 'Add Website URL',
    description: 'Crawl web pages or arXiv abstracts',
    icon: Link,
    color: '#22c55e',
  },
  {
    id: 'youtube_video',
    title: 'Add YouTube Video',
    description: 'Extract transcripts & audio insights',
    icon: Video,
    color: '#ef4444',
  },
  {
    id: 'paste_text',
    title: 'Paste Text / Notes',
    description: 'Raw notes, scratchpads, prompt snippets',
    icon: FileText,
    color: '#f59e0b',
  },
  {
    id: 'google_drive',
    title: 'Connect Google Drive',
    description: 'Sync research folders, documents, or team drives',
    icon: HardDrive,
    color: '#3b82f6',
    isFullWidth: true,
  },
];

const uploadFormats = ['PDF', 'DOCX', 'TXT', 'CSV', 'Parquet'];

const schema = zod.object({
  sourceType: zod.enum(['upload_files', 'website_url', 'youtube_video', 'paste_text', 'google_drive']),
  websiteUrl: zod.string().url('Please enter a valid URL').optional(),
  youtubeUrl: zod.string().url('Please enter a valid YouTube URL').optional(),
  pasteContent: zod.string().min(1, 'Please paste some text'),
  googleDrive: zod.boolean(),
  file: zod.instanceof(File).optional(),
});

type FormData = zod.infer<typeof schema>;

const AddSource: React.FC<AddSourceProps> = ({ isOpen, onClose, onSubmit }) => {
  const [selectedSourceType, setSelectedSourceType] = useState<string>('upload_files');
  const [isDragging, setIsDragging] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
    reset,
  } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: {
      sourceType: 'upload_files',
      websiteUrl: '',
      youtubeUrl: '',
      pasteContent: '',
      googleDrive: false,
      file: undefined,
    },
  });

  const selectedSource = sourceTypes.find((s) => s.id === selectedSourceType);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const files = e.dataTransfer.files;
    if (files.length > 0) {
      const file = files[0];
      validateFile(file);
      if (file) {
        setSelectedFile(file);
        reset({ ...watch(), file });
      }
    }
  };

  const validateFile = (file: File) => {
    const allowedTypes = ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain', 'text/csv', 'application/x-parquet'];
    const maxSize = 100 * 1024 * 1024; // 100MB

    if (!allowedTypes.includes(file.type)) {
      alert(`Invalid file type. Allowed: ${uploadFormats.join(', ')}`);
      return false;
    }

    if (file.size > maxSize) {
      alert(`File size exceeds 100MB limit`);
      return false;
    }

    return true;
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      validateFile(file);
      if (file) {
        setSelectedFile(file);
        reset({ ...watch(), file });
      }
    }
  };

  const handleSubmitForm = (data: FormData) => {
    const payload = {
      sourceType: data.sourceType,
      ...(data.websiteUrl && { websiteUrl: data.websiteUrl }),
      ...(data.youtubeUrl && { youtubeUrl: data.youtubeUrl }),
      ...(data.pasteContent && { pasteContent: data.pasteContent }),
      ...(data.googleDrive && { googleDrive: true }),
      ...(selectedFile && { file: selectedFile }),
    };

    onSubmit(payload);
    onClose();
    reset();
  };

  const [hover, setHover] = useState(false);

  if (!isOpen) return null;

  const styles = {
    modalOverlay: {
      position: 'fixed' as const,
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: 'rgba(0, 0, 0, 0.6)',
      backdropFilter: 'blur(4px)',
      display: 'flex' as const,
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 50,
      padding: '1rem',
    },
    modalContainer: {
      backgroundColor: '#0a0a0f',
      border: '1px solid #1a1a2e',
      borderRadius: '0.75rem',
      width: '100%',
      maxWidth: '41rem',
      maxHeight: '90vh',
      overflowY: 'auto' as const,
      boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
    },
    header: {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: '1.5rem',
      borderBottom: '1px solid #1a1a2e',
    },
    headerContent: {
      display: 'flex',
      alignItems: 'center',
      gap: '0.75rem',
    },
    headerIcon: {
      width: '2.5rem',
      height: '2.5rem',
      borderRadius: '0.375rem',
      background: 'linear-gradient(135deg, #8b5cf6 0%, #7c3aed 100%)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerTitle: {
      color: '#ffffff',
      fontSize: '1.125rem',
      fontWeight: 600,
      margin: 0,
    },
    knowledgeBadge: {
      display: 'inline-block',
      padding: '0.25rem 0.75rem',
      background: 'linear-gradient(90deg, rgba(46, 204, 113, 0.1) 0%, rgba(46, 204, 113, 0.05) 100%)',
      border: '1px solid rgba(46, 204, 113, 0.25)',
      borderRadius: '9999px',
      fontSize: '0.75rem',
      fontWeight: 500,
      color: '#26cc71',
    },
    closeBtn: {
      padding: '0.5rem',
      background: 'transparent',
      border: 'none',
      borderRadius: '0.375rem',
      cursor: 'pointer',
      transition: 'background-color 0.2s',
    },
    closeIcon: {
      width: '1.25rem',
      height: '1.25rem',
      color: '#9ca3af',
    },
    content: {
      padding: '1.5rem',
    },
    introText: {
      color: '#9ca3af',
      fontSize: '0.875rem',
      marginBottom: '1.5rem',
    },
    sectionTitle: {
      color: '#9ca3af',
      fontSize: '0.875rem',
      fontWeight: 500,
      marginBottom: '0.75rem',
    },
    grid: {
      display: 'grid',
      gridTemplateColumns: '1fr',
      gap: '1rem',
    },
    sourceCard: {
      position: 'relative' as const,
      padding: '1rem',
      borderRadius: '0.5rem',
      border: '2px solid #1a1a2e',
      background: '#0f0f15',
      transition: 'all 0.2s',
      cursor: 'pointer',
    },
    sourceCardSelected: {
      border: '2px solid #8b5cf6',
      background: 'linear-gradient(135deg, rgba(139, 92, 246, 0.1) 0%, rgba(139, 92, 246, 0.05) 100%)',
    },
    checkmark: {
      position: 'absolute' as const,
      top: '0.75rem',
      right: '0.75rem',
      width: '1.25rem',
      height: '1.25rem',
      borderRadius: '50%',
      backgroundColor: 'rgba(46, 204, 113, 0.2)',
      border: '1px solid #22c55e',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    },
    cardContent: {
      display: 'flex',
      alignItems: 'flex-start',
      gap: '0.75rem',
    },
    sourceIcon: {
      width: '2.5rem',
      height: '2.5rem',
      borderRadius: '0.375rem',
      background: 'linear-gradient(135deg, #8b5cf6 0%, #7c3aed 100%)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    sourceTitle: {
      color: '#ffffff',
      fontSize: '0.9375rem',
      fontWeight: 500,
      margin: 0,
    },
    sourceDesc: {
      color: '#6b7280',
      fontSize: '0.8125rem',
      marginTop: '0.25rem',
      margin: 0,
    },
    uploadSection: {
      marginBottom: '1.5rem',
    },
    uploadDropZone: {
      position: 'relative' as const,
      border: '2px dashed #2a2a4e',
      borderRadius: '0.5rem',
      padding: '3rem 1rem',
      textAlign: 'center' as const,
      transition: 'all 0.2s',
    },
    uploadDropZoneDragging: {
      border: '2px dashed #8b5cf6',
      backgroundColor: 'rgba(139, 92, 246, 0.05)',
    },
    uploadDropZoneSelected: {
      border: '2px dashed #22c55e',
      backgroundColor: 'rgba(46, 204, 113, 0.05)',
    },
    fileInput: {
      position: 'absolute' as const,
      inset: 0,
      width: '100%',
      height: '100%',
      opacity: 0,
      cursor: 'pointer',
    },
    filePreview: {
      display: 'flex',
      alignItems: 'center',
      gap: '0.5rem',
    },
    fileIcon: {
      width: '3rem',
      height: '3rem',
      borderRadius: '50%',
      backgroundColor: 'rgba(46, 204, 113, 0.2)',
      border: '1px solid rgba(46, 204, 113, 0.4)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    },
    fileName: {
      color: '#ffffff',
      fontWeight: 500,
      margin: 0,
    },
    fileSize: {
      color: '#6b7280',
      fontSize: '0.8125rem',
      margin: 0,
    },
    uploadEmpty: {
      display: 'flex',
      alignItems: 'center',
      gap: '0.75rem',
    },
    emptyIcon: {
      width: '3.5rem',
      height: '3.5rem',
      borderRadius: '50%',
      background: 'linear-gradient(135deg, #8b5cf6 0%, #7c3aed 100%)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    },
    uploadText: {
      color: '#a78bfa',
      fontWeight: 500,
      margin: 0,
    },
    uploadSubtext: {
      color: '#6b7280',
      fontSize: '0.8125rem',
      margin: 0,
    },
    settingsPills: {
      display: 'flex',
      gap: '0.5rem',
      marginTop: '1rem',
      justifyContent: 'center',
    },
    pill: {
      padding: '0.25rem 0.75rem',
      backgroundColor: '#1a1a2e',
      border: '1px solid #2a2a4e',
      borderRadius: '0.375rem',
      fontSize: '0.75rem',
      color: '#9ca3af',
    },
    footer: {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: '1rem',
      borderTop: '1px solid #1a1a2e',
    },
    footerLeft: {
      display: 'flex',
      alignItems: 'center',
      gap: '0.5rem',
    },
    footerIcon: {
      width: '1rem',
      height: '1rem',
      color: '#26cc71',
    },
    footerText: {
      color: '#26cc71',
      fontSize: '0.875rem',
    },
    footerButtons: {
      display: 'flex',
      alignItems: 'center',
      gap: '0.75rem',
    },
    cancelBtn: {
      padding: '0.625rem 1.5rem',
      borderRadius: '0.375rem',
      backgroundColor: '#1a1a2e',
      color: '#d1d5db',
      fontSize: '0.875rem',
      fontWeight: 500,
      cursor: 'pointer',
      transition: 'background-color 0.2s',
    },
    submitBtn: {
      padding: '0.625rem 1.5rem',
      borderRadius: '0.375rem',
      background: 'linear-gradient(90deg, #8b5cf6 0%, #7c3aed 100%)',
      color: '#ffffff',
      fontSize: '0.875rem',
      fontWeight: 500,
      cursor: 'pointer',
      transition: 'all 0.2s',
      boxShadow: '0 4px 6px -1px rgba(139, 92, 246, 0.1)',
    },
    submitBtnHover: {
      background: 'linear-gradient(90deg, #7c3aed 0%, #6d28d9 100%)',
    },
    submitIcon: {
      width: '1rem',
      height: '1rem',
    },
  };

  const renderSourceCard = (source: typeof sourceTypes[0]) => {
    const isSelected = selectedSourceType === source.id;
    const Icon = source.icon;

    return (
      <button
        key={source.id}
        onClick={() => setSelectedSourceType(source.id)}
        style={{
          ...styles.sourceCard,
          ...(isSelected ? styles.sourceCardSelected : {}),
        }}
      >
        {isSelected && (
          <div style={styles.checkmark}>
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#22c55e"
              strokeWidth="2"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          </div>
        )}
        <div style={styles.cardContent}>
          <div style={{
            ...styles.sourceIcon,
            background: `linear-gradient(135deg, ${source.color} 0%, ${source.color} 100%)`,
          }}>
            <Icon style={{ width: '1.25rem', height: '1.25rem', color: '#ffffff' }} />
          </div>
          <div>
            <h4 style={styles.sourceTitle}>{source.title}</h4>
            <p style={styles.sourceDesc}>{source.description}</p>
          </div>
        </div>
      </button>
    );
  };

  const renderUploadZone = () => {
    if (selectedFile) {
      return (
        <div style={styles.filePreview}>
          <div style={styles.fileIcon}>
            <svg
              width="1.5rem"
              height="1.5rem"
              fill="none"
              stroke="#22c55e"
              viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <div>
            <p style={styles.fileName}>{selectedFile.name}</p>
            <p style={styles.fileSize}>{(selectedFile.size / 1024 / 1024).toFixed(2)} MB</p>
          </div>
        </div>
      );
    }

    return (
      <div style={styles.uploadEmpty}>
        <div style={styles.emptyIcon}>
          <svg
            width="1.75rem"
            height="1.75rem"
            fill="none"
            stroke="#ffffff"
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
          </svg>
        </div>
        <p style={styles.uploadText}>
          <u>Click to upload</u> or drag and drop files here
        </p>
        <p style={styles.uploadSubtext}>{uploadFormats.join(', ')}, up to 100MB per file</p>
      </div>
    );
  };

  return (
    <div style={styles.modalOverlay}>
      <div style={styles.modalContainer}>
        {/* Header */}
        <div style={styles.header}>
          <div style={styles.headerContent}>
            <div style={styles.headerIcon}>
              <FileUp style={{ width: '1.5rem', height: '1.5rem', color: '#ffffff' }} />
            </div>
            <div>
              <h2 style={styles.headerTitle}>Add Source</h2>
              <span style={styles.knowledgeBadge}>Knowledge Base</span>
            </div>
          </div>
          <button style={styles.closeBtn} onClick={onClose}>
            <X style={styles.closeIcon} />
          </button>
        </div>

        {/* Content */}
        <div style={styles.content}>
          <p style={styles.introText}>
            Connect documents, links, or notes to ground your AI research
          </p>

          {/* Source Type Selection */}
          <div style={styles.sectionTitle}>SELECT SOURCE TYPE</div>
          <div style={styles.grid}>
            {sourceTypes.map(renderSourceCard)}
          </div>

          {/* Upload Files Section */}
          <div style={styles.sectionTitle}>UPLOAD FILES</div>
          <div
            style={{
              ...styles.uploadDropZone,
              ...(isDragging ? styles.uploadDropZoneDragging : {}),
              ...(selectedFile ? styles.uploadDropZoneSelected : {}),
            }}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            <input
              style={styles.fileInput}
              type="file"
              onChange={handleFileSelect}
              accept=".pdf,.docx,.txt,.csv,.parquet"
            />
            {renderUploadZone()}
          </div>
          {selectedFile && (
            <div style={styles.settingsPills}>
              <span style={styles.pill}>Auto OCR</span>
              <span style={styles.pill}>Embedding: 1536-dim</span>
              <span style={styles.pill}>Chunk size: 512</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div style={styles.footer}>
          <div style={styles.footerLeft}>
            <svg
              style={styles.footerIcon}
              fill="none"
              stroke="#26cc71"
              viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
            </svg>
            <span style={styles.footerText}>Encrypted & private parsing</span>
          </div>
          <div style={styles.footerButtons}>
            <button style={styles.cancelBtn} onClick={onClose}>
              Cancel
            </button>
            <button
              style={{
                ...styles.submitBtn,
                ...(hover ? styles.submitBtnHover : {})
              }}
              onClick={() => {
                handleSubmit(handleSubmitForm)();
              }}
              onMouseEnter={() => setHover(true)}
              onMouseLeave={() => setHover(false)}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <svg
                  style={styles.submitIcon}
                  fill="none"
                  stroke="#ffffff"
                  viewBox="0 0 24 24"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4" />
                </svg>
                Add Source
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AddSource;
