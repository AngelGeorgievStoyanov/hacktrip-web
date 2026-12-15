'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Avatar, Box, Button, CircularProgress, Stack, Typography } from '@mui/material';
import { adminApi } from '@/api/admin';
import { DeleteUserImageIcon } from '@/constants/icons';
import { useConfirm } from '@/components/common/ConfirmDialog';
import ImageUploadField from '@/components/images/ImageUploadField';
import { AppImage } from '@/components/images/AppImage';
import { ImageLightbox } from '@/components/images/ImageLightbox';
import { getGenericErrorMessage } from '@/lib/errors';
import type { ImageDto } from '@/types';
import { UI_SIZES } from '@/constants/ui/sizes';
import { COLUMN_STACK_SX } from '@/styles/presets/layouts';
import { BUTTON_STYLES } from '@/styles/presets/buttons';
import {
  ADMIN_PROFILE_AVATAR_INTERACTIVE_SX,
  ADMIN_PROFILE_IMAGE_UPLOAD_BUTTON_SX,
} from '@/styles/presets/profile-image';

export function AdminUserProfileImage({ userRef }: { userRef: string }) {
  const queryClient = useQueryClient();
  const { confirm } = useConfirm();
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const imageQuery = useQuery({
    queryKey: ['admin', 'user', userRef, 'image'],
    queryFn: () => adminApi.getUserProfileImage(userRef),
  });

  const uploadMutation = useMutation({
    mutationFn: (file: File) => adminApi.uploadUserProfileImage(userRef, file),
    onSuccess: (image) => {
      queryClient.setQueryData<ImageDto | null>(['admin', 'user', userRef, 'image'], image);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      setFiles([]);
      setError(null);
    },
    onError: (cause) => setError(getGenericErrorMessage(cause)),
  });

  const deleteMutation = useMutation({
    mutationFn: () => adminApi.deleteUserProfileImage(userRef),
    onSuccess: () => {
      queryClient.setQueryData<ImageDto | null>(['admin', 'user', userRef, 'image'], null);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      setFiles([]);
      setError(null);
    },
    onError: (cause) => setError(getGenericErrorMessage(cause)),
  });

  const image = imageQuery.data;

  return (
    <Box sx={COLUMN_STACK_SX}>
      <Typography variant="h6">Profile image</Typography>
      {error ? (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      ) : null}
      {imageQuery.isLoading ? <CircularProgress size={24} /> : null}
      {imageQuery.error ? (
        <Alert severity="error">{getGenericErrorMessage(imageQuery.error)}</Alert>
      ) : null}
      {image ? (
        <Stack direction="row" spacing={2} alignItems="center">
          <Avatar
            component="button"
            type="button"
            aria-label="Open profile image"
            onClick={() => setLightboxOpen(true)}
            sx={ADMIN_PROFILE_AVATAR_INTERACTIVE_SX}
          >
            <AppImage
              image={image}
              alt="User profile image"
              preset="profile"
              useThumbnail
              fill
              sizes="88px"
            />
          </Avatar>
          <Button
            color="error"
            variant="outlined"
            sx={BUTTON_STYLES.deleteText}
            startIcon={<DeleteUserImageIcon />}
            disabled={deleteMutation.isPending || uploadMutation.isPending}
            onClick={() => {
              void confirm('Delete this user profile image?', 'Delete profile image').then((ok) => {
                if (ok) deleteMutation.mutate();
              });
            }}
          >
            {deleteMutation.isPending ? (
              <CircularProgress size={UI_SIZES.smallIndicator} />
            ) : (
              'Delete image'
            )}
          </Button>
        </Stack>
      ) : !imageQuery.isLoading && !imageQuery.error ? (
        <Typography variant="body2" color="text.secondary">
          No profile image uploaded.
        </Typography>
      ) : null}
      <ImageUploadField files={files} setFiles={setFiles} maxImages={1} />
      <Button
        variant="contained"
        disabled={files.length !== 1 || uploadMutation.isPending || deleteMutation.isPending}
        onClick={() => uploadMutation.mutate(files[0])}
        sx={ADMIN_PROFILE_IMAGE_UPLOAD_BUTTON_SX}
      >
        {uploadMutation.isPending ? (
          <CircularProgress size={UI_SIZES.smallIndicator} />
        ) : image ? (
          'Replace image'
        ) : (
          'Upload image'
        )}
      </Button>
      {image ? (
        <ImageLightbox
          images={[image]}
          index={lightboxOpen ? 0 : null}
          alt="User profile image"
          onIndexChange={() => undefined}
          onClose={() => setLightboxOpen(false)}
        />
      ) : null}
    </Box>
  );
}
