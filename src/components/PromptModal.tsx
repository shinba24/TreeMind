import React, { useState, useEffect } from 'react';
import {
  Modal, View, Text, TextInput, TouchableOpacity,
  StyleSheet, KeyboardAvoidingView, Platform,
} from 'react-native';

export interface PromptModalProps {
  visible: boolean;
  title: string;
  message?: string;
  defaultValue?: string;
  placeholder?: string;
  onConfirm: (value: string) => void;
  onCancel: () => void;
}

const PromptModal: React.FC<PromptModalProps> = ({
  visible, title, message, defaultValue = '', placeholder, onConfirm, onCancel,
}) => {
  const [value, setValue] = useState(defaultValue);

  useEffect(() => {
    if (visible) setValue(defaultValue ?? '');
  }, [visible, defaultValue]);

  const handleConfirm = () => onConfirm(value);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCancel}
      statusBarTranslucent
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.overlay}
      >
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onCancel} />
        <View style={styles.dialog}>
          <Text style={styles.title}>{title}</Text>
          {message ? <Text style={styles.message}>{message}</Text> : null}
          <TextInput
            style={styles.input}
            value={value}
            onChangeText={setValue}
            placeholder={placeholder ?? '入力してください'}
            placeholderTextColor="#9CA3AF"
            autoFocus
            selectTextOnFocus
            returnKeyType="done"
            onSubmitEditing={handleConfirm}
          />
          <View style={styles.buttons}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onCancel}>
              <Text style={styles.cancelText}>キャンセル</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.confirmBtn} onPress={handleConfirm}>
              <Text style={styles.confirmText}>OK</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1, justifyContent: 'center', alignItems: 'center',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  dialog: {
    width: '85%', maxWidth: 340,
    backgroundColor: '#fff', borderRadius: 16, padding: 22,
    shadowColor: '#000', shadowOpacity: 0.22, shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 }, elevation: 12,
    zIndex: 1,
  },
  title: { fontSize: 17, fontWeight: '700', color: '#1C2B3A', marginBottom: 4 },
  message: { fontSize: 13, color: '#6B7B8D', marginBottom: 12, lineHeight: 18 },
  input: {
    borderWidth: 1.5, borderColor: '#D1D9E6', borderRadius: 9,
    paddingHorizontal: 12, paddingVertical: 9,
    fontSize: 15, color: '#1C2B3A',
    marginBottom: 16, backgroundColor: '#F7F9FC',
  },
  buttons: { flexDirection: 'row', gap: 10 },
  cancelBtn: {
    flex: 1, paddingVertical: 11, borderRadius: 9,
    backgroundColor: '#F1F5F9', alignItems: 'center',
  },
  cancelText: { fontSize: 15, fontWeight: '600', color: '#6B7B8D' },
  confirmBtn: {
    flex: 1, paddingVertical: 11, borderRadius: 9,
    backgroundColor: '#185FA5', alignItems: 'center',
  },
  confirmText: { fontSize: 15, fontWeight: '700', color: '#fff' },
});

export default PromptModal;
