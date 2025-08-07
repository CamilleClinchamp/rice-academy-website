import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  SafeAreaView,
  Modal,
  Alert,
  Dimensions,
  Animated,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { API_BASE_URL } from '../config/api';

const { width } = Dimensions.get('window');

interface Package {
  id: string;
  name: string;
  attendeeName: string;
  totalCredits: number;
  usedCredits: number;
  remainingCredits: number;
  expiryDate: string;
  type: 'class' | 'lesson' | 'camp';
  program?: string;
  accountOwnerName?: string;
  email?: string;
  phone?: string;
  studentId?: number;
  userId?: number;
}

interface ScheduledLesson {
  id: number;
  date: string;
  coachName: string;
  program: string;
  studentName: string;
  accountOwnerName: string;
  email: string;
  phone: string;
  packageName: string;
  packageProgram: string;
  relationship: string;
}

interface SelectedDate {
  date: string;
  day: number;
  month: string;
  year: number;
}

interface TutorialStep {
  id: string;
  title: string;
  description: string;
  targetRef?: any;
}

const ScheduleScreen: React.FC<{ navigation: any, route?: any }> = ({ navigation, route }) => {
  const [selectedDates, setSelectedDates] = useState<SelectedDate[]>([]);
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [showInsufficientCreditsModal, setShowInsufficientCreditsModal] = useState(false);
  const [showLockConfirmationModal, setShowLockConfirmationModal] = useState(false);
  const [showInstructionModal, setShowInstructionModal] = useState(false);
  const [selectedPackage, setSelectedPackage] = useState<Package | null>(null);
  
  // Data loading states
  const [userPackages, setUserPackages] = useState<Package[]>([]);
  const [scheduledLessons, setScheduledLessons] = useState<ScheduledLesson[]>([]);
  const [loadingPackages, setLoadingPackages] = useState(true);
  const [loadingLessons, setLoadingLessons] = useState(false);
  const [schedulingLesson, setSchedulingLesson] = useState(false);
  
  // Tutorial state
  const [showTutorial, setShowTutorial] = useState(false);
  const [currentTutorialStep, setCurrentTutorialStep] = useState(0);
  const [hasSeenTutorial, setHasSeenTutorial] = useState(false);
  const [scrollViewRef, setScrollViewRef] = useState<any>(null);
  
  // Animation refs
  const calendarAnimation = useRef(new Animated.Value(0)).current;
  const calendarScaleAnimation = useRef(new Animated.Value(0.8)).current;
  const calendarOpacityAnimation = useRef(new Animated.Value(0)).current;

  // Tutorial steps
  const tutorialSteps: TutorialStep[] = [
    {
      id: 'package-selection',
      title: 'Select Your Package',
      description: 'Choose which person\'s package you want to use for scheduling classes. Each package has different credits and expiry dates.',
    },
    {
      id: 'calendar-selection',
      title: 'Choose Your Dates',
      description: 'Tap on the calendar dates to select when you want to attend classes. You can select multiple dates.',
    },
    {
      id: 'lock-schedule',
      title: 'Lock Your Schedule',
      description: 'Once you\'ve selected your preferred dates, tap "Lock Schedule" to confirm your bookings.',
    },
  ];

  // Load user packages from API
  const loadUserPackages = async () => {
    try {
      setLoadingPackages(true);
      const response = await fetch(`${API_BASE_URL}/api/user-packages`, {
        credentials: 'include',
      });
      
      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }
      
      const data = await response.json();
      if (data.success) {
        setUserPackages(data.packages);
        console.log('📦 Loaded user packages:', data.packages);
      } else {
        console.error('❌ Failed to load packages:', data.error);
        Alert.alert('Error', 'Failed to load packages');
      }
    } catch (error) {
      console.error('❌ Error loading packages:', error);
      Alert.alert('Error', 'Failed to load packages. Please try again.');
    } finally {
      setLoadingPackages(false);
    }
  };

  // Load scheduled lessons for current month
  const loadScheduledLessons = async () => {
    try {
      setLoadingLessons(true);
      const startDate = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1);
      const endDate = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 0);
      
      const response = await fetch(
        `${API_BASE_URL}/api/scheduled-lessons?startDate=${startDate.toISOString().split('T')[0]}&endDate=${endDate.toISOString().split('T')[0]}`,
        {
          credentials: 'include',
        }
      );
      
      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }
      
      const data = await response.json();
      if (data.success) {
        setScheduledLessons(data.lessons);
        console.log('📅 Loaded scheduled lessons:', data.lessons);
      } else {
        console.error('❌ Failed to load scheduled lessons:', data.error);
      }
    } catch (error) {
      console.error('❌ Error loading scheduled lessons:', error);
    } finally {
      setLoadingLessons(false);
    }
  };

  // Load data on component mount
  useEffect(() => {
    loadUserPackages();
  }, []);

  // Load scheduled lessons when month changes
  useEffect(() => {
    loadScheduledLessons();
  }, [currentMonth]);

  // Get current package (most recent or most credits remaining)
  useEffect(() => {
    if (userPackages.length > 0) {
      const current = userPackages.reduce((prev, current) => 
        current.remainingCredits > prev.remainingCredits ? current : prev
      );
      setSelectedPackage(current);
    }
  }, [userPackages]);

  // Check if we should show the instruction modal (coming from purchase)
  useEffect(() => {
    if (route?.params?.showInstructionModal) {
      // Clear the parameter to prevent showing modal again
      navigation.setParams({ showInstructionModal: undefined });
      // Show modal after a short delay
      setTimeout(() => {
        setShowInstructionModal(true);
      }, 500);
    }
  }, [route?.params?.showInstructionModal]);

  // Tutorial will only be shown when user clicks the tutorial button
  // Removed automatic tutorial display

  const startTutorial = () => {
    setCurrentTutorialStep(0);
    setShowTutorial(true);
    // Reset animations
    calendarAnimation.setValue(0);
    calendarScaleAnimation.setValue(0.8);
    calendarOpacityAnimation.setValue(0);
  };

  const nextTutorialStep = () => {
    if (currentTutorialStep < tutorialSteps.length - 1) {
      const nextStep = currentTutorialStep + 1;
      
      // Scroll to calendar for step 1 (Choose Your Dates)
      if (nextStep === 1 && scrollViewRef) {
        // First hide the current tooltip by setting to null
        setCurrentTutorialStep(-1);
        // Then scroll down
        setTimeout(() => {
          scrollViewRef.scrollTo({ y: 200, animated: true });
          // After scroll animation completes, show the new tooltip and animate calendar
          setTimeout(() => {
            setCurrentTutorialStep(nextStep);
            // Animate calendar appearance
            Animated.parallel([
              Animated.timing(calendarScaleAnimation, {
                toValue: 1,
                duration: 600,
                useNativeDriver: true,
              }),
              Animated.timing(calendarOpacityAnimation, {
                toValue: 1,
                duration: 400,
                useNativeDriver: true,
              }),
              Animated.timing(calendarAnimation, {
                toValue: 1,
                duration: 800,
                useNativeDriver: true,
              }),
            ]).start();
          }, 500);
        }, 100);
      } else {
        setCurrentTutorialStep(nextStep);
      }
    } else {
      // Tutorial completed
      setShowTutorial(false);
      setHasSeenTutorial(true);
      // In a real app, you'd save this to AsyncStorage
    }
  };

  const skipTutorial = () => {
    setShowTutorial(false);
    setHasSeenTutorial(true);
    // In a real app, you'd save this to AsyncStorage
  };

  const getDaysInMonth = (date: Date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const firstDayOfMonth = new Date(year, month, 1).getDay();
    
    const days = [];
    
    // Add empty days for padding
    for (let i = 0; i < firstDayOfMonth; i++) {
      days.push(null);
    }
    
    // Add days of the month
    for (let i = 1; i <= daysInMonth; i++) {
      days.push(i);
    }
    
    return days;
  };

  const getMonthName = (date: Date) => {
    return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  };

  const isDateSelected = (day: number) => {
    if (!day) return false;
    const dateString = `${currentMonth.getFullYear()}-${String(currentMonth.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return selectedDates.some(date => date.date === dateString);
  };

  const isDateInPast = (day: number) => {
    if (!day) return false;
    const date = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), day);
    return date < new Date(new Date().setHours(0, 0, 0, 0));
  };

  const isDateScheduled = (day: number) => {
    if (!day) return false;
    const dateString = `${currentMonth.getFullYear()}-${String(currentMonth.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return scheduledLessons.some(lesson => lesson.date === dateString);
  };

  const handleDatePress = (day: number) => {
    if (!day || isDateInPast(day)) return;

    const dateString = `${currentMonth.getFullYear()}-${String(currentMonth.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const monthName = currentMonth.toLocaleDateString('en-US', { month: 'long' });
    
    const newDate: SelectedDate = {
      date: dateString,
      day,
      month: monthName,
      year: currentMonth.getFullYear(),
    };

    if (isDateSelected(day)) {
      // Remove date if already selected
      setSelectedDates(prev => prev.filter(d => d.date !== dateString));
    } else {
      // Check if user has enough credits
      if (selectedPackage && selectedDates.length >= selectedPackage.remainingCredits) {
        setShowInsufficientCreditsModal(true);
        return;
      }
      
      // Add date
      setSelectedDates(prev => [...prev, newDate]);
    }
  };

  const handleLockSchedule = async () => {
    if (selectedDates.length === 0) {
      Alert.alert('No Dates Selected', 'Please select at least one date to schedule.');
      return;
    }
    setShowLockConfirmationModal(true);
  };

  const confirmLockSchedule = async () => {
    if (!selectedPackage) {
      Alert.alert('Error', 'No package selected');
      return;
    }

    try {
      setSchedulingLesson(true);
      
      // Schedule each selected date
      for (const selectedDate of selectedDates) {
        const response = await fetch(`${API_BASE_URL}/api/schedule-lesson`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          credentials: 'include',
          body: JSON.stringify({
            packageId: selectedPackage.id,
            selectedDate: selectedDate.date,
            coachName: 'Coach TBD', // This would come from coach selection
            program: selectedPackage.program || 'General',
            studentId: selectedPackage.studentId
          }),
        });

        if (!response.ok) {
          const errorData = await response.json();
          throw new Error(errorData.error || 'Failed to schedule lesson');
        }
      }

      // Refresh packages and lessons
      await loadUserPackages();
      await loadScheduledLessons();
      
      // Clear selected dates
      setSelectedDates([]);
      setShowLockConfirmationModal(false);
      
      Alert.alert(
        'Schedule Locked!', 
        `Successfully scheduled ${selectedDates.length} class(es). You will receive confirmation details shortly.`,
        [{ text: 'OK' }]
      );
    } catch (error) {
      console.error('❌ Error scheduling lessons:', error);
      Alert.alert('Error', 'Failed to schedule lessons. Please try again.');
    } finally {
      setSchedulingLesson(false);
    }
  };

  const handleGetMoreCredits = () => {
    setShowInsufficientCreditsModal(false);
    // Navigate to Booking screen to get more credits
    // Note: In a real app, you might want to create a dedicated "Buy Credits" screen
    navigation.navigate('Booking');
  };

  const navigateToPreviousMonth = () => {
    setCurrentMonth(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
  };

  const navigateToNextMonth = () => {
    setCurrentMonth(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
  };

  const days = getDaysInMonth(currentMonth);

  if (loadingPackages) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#3b82f6" />
          <Text style={styles.loadingText}>Loading your packages...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView 
        ref={setScrollViewRef}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerContent}>
            <Text style={styles.headerTitle}>Schedule Classes</Text>
            <TouchableOpacity style={styles.tutorialButton} onPress={startTutorial}>
              <Ionicons name="help-circle-outline" size={20} color="#3b82f6" />
            </TouchableOpacity>
          </View>
          <Text style={styles.headerSubtitle}>Select your preferred dates</Text>
        </View>

        {/* Package Selector */}
        <View style={styles.packageSelectorCard}>
          <Text style={styles.packageSelectorTitle}>Select Package</Text>
          <Text style={styles.packageSelectorSubtitle}>Choose which person's package to use</Text>
          
          {userPackages.length === 0 ? (
            <View style={styles.noPackagesContainer}>
              <Ionicons name="card-outline" size={40} color="#9ca3af" />
              <Text style={styles.noPackagesTitle}>No Active Packages</Text>
              <Text style={styles.noPackagesSubtitle}>
                You don't have any active packages with remaining credits.
              </Text>
              <TouchableOpacity 
                style={styles.getPackagesButton}
                onPress={() => navigation.navigate('Booking')}
              >
                <Text style={styles.getPackagesButtonText}>Get Packages</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.packageSelector}>
              {userPackages.map((pkg) => (
                <TouchableOpacity
                  key={pkg.id}
                  style={[
                    styles.packageOption,
                    selectedPackage?.id === pkg.id && styles.packageOptionSelected
                  ]}
                  onPress={() => setSelectedPackage(pkg)}
                >
                  <View style={styles.packageOptionHeader}>
                    <Ionicons 
                      name={pkg.type === 'lesson' ? 'person' : pkg.type === 'camp' ? 'tennisball' : 'people'} 
                      size={20} 
                      color={selectedPackage?.id === pkg.id ? '#fff' : '#3b82f6'} 
                    />
                    <Text style={[
                      styles.packageOptionName,
                      selectedPackage?.id === pkg.id && styles.packageOptionNameSelected
                    ]}>
                      {pkg.name}
                    </Text>
                  </View>
                  <Text style={[
                    styles.packageOptionAttendee,
                    selectedPackage?.id === pkg.id && styles.packageOptionAttendeeSelected
                  ]}>
                    {pkg.attendeeName}
                  </Text>
                  <View style={styles.packageOptionCredits}>
                    <Text style={[
                      styles.packageOptionCreditsText,
                      selectedPackage?.id === pkg.id && styles.packageOptionCreditsTextSelected
                    ]}>
                      {pkg.remainingCredits} credits left
                    </Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
        </View>

        {/* Selected Package Info */}
        {selectedPackage && (
          <View style={styles.packageCard}>
            <View style={styles.packageHeader}>
              <Ionicons name="card" size={24} color="#3b82f6" />
              <View style={styles.packageInfo}>
                <Text style={styles.packageName}>{selectedPackage.name}</Text>
                <Text style={styles.packageAttendee}>for {selectedPackage.attendeeName}</Text>
              </View>
            </View>
            <View style={styles.creditsInfo}>
              <View style={styles.creditItem}>
                <Text style={styles.creditLabel}>Total Credits</Text>
                <Text style={styles.creditValue}>{selectedPackage.totalCredits}</Text>
              </View>
              <View style={styles.creditItem}>
                <Text style={styles.creditLabel}>Used</Text>
                <Text style={styles.creditValue}>{selectedPackage.usedCredits}</Text>
              </View>
              <View style={styles.creditItem}>
                <Text style={styles.creditLabel}>Remaining</Text>
                <Text style={[styles.creditValue, styles.remainingCredits]}>
                  {selectedPackage.remainingCredits}
                </Text>
              </View>
            </View>
            <Text style={styles.expiryText}>
              Expires: {new Date(selectedPackage.expiryDate).toLocaleDateString()}
            </Text>
          </View>
        )}

        {/* Calendar */}
        <View style={styles.calendarCard}>
          <View style={styles.calendarHeader}>
            <TouchableOpacity onPress={navigateToPreviousMonth} style={styles.monthButton}>
              <Ionicons name="chevron-back" size={24} color="#3b82f6" />
            </TouchableOpacity>
            <Text style={styles.monthTitle}>{getMonthName(currentMonth)}</Text>
            <TouchableOpacity onPress={navigateToNextMonth} style={styles.monthButton}>
              <Ionicons name="chevron-forward" size={24} color="#3b82f6" />
            </TouchableOpacity>
          </View>

          {/* Day headers */}
          <View style={styles.dayHeaders}>
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
              <Text key={day} style={styles.dayHeader}>{day}</Text>
            ))}
          </View>

          {/* Calendar grid */}
          <View style={styles.calendarGrid}>
            {days.map((day, index) => (
              <TouchableOpacity
                key={index}
                style={[
                  styles.calendarDay,
                  day ? (isDateSelected(day) ? styles.selectedDay : null) : null,
                  day ? (isDateInPast(day) ? styles.pastDay : null) : null,
                  day ? (isDateScheduled(day) ? styles.scheduledDay : null) : null,
                ]}
                onPress={() => day && handleDatePress(day)}
                disabled={!day || (day ? isDateInPast(day) : true)}
              >
                {day && (
                  <Text style={[
                    styles.dayText,
                    isDateSelected(day) ? styles.selectedDayText : null,
                    isDateInPast(day) ? styles.pastDayText : null,
                    isDateScheduled(day) ? styles.scheduledDayText : null,
                  ]}>
                    {day}
                  </Text>
                )}
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Selected Dates Counter */}
        <View style={styles.counterCard}>
          <Text style={styles.counterTitle}>Selected Dates</Text>
          <View style={styles.counterInfo}>
            <Text style={styles.counterValue}>{selectedDates.length}</Text>
            <Text style={styles.counterLabel}>
              of {selectedPackage?.remainingCredits || 0} available
            </Text>
          </View>
          {selectedDates.length > 0 && (
            <View style={styles.selectedDatesList}>
              {selectedDates.map((date, index) => (
                <View key={index} style={styles.selectedDateItem}>
                  <Text style={styles.selectedDateText}>
                    {date.month} {date.day}, {date.year}
                  </Text>
                  <TouchableOpacity
                    onPress={() => handleDatePress(date.day)}
                    style={styles.removeDateButton}
                  >
                    <Ionicons name="close-circle" size={20} color="#ef4444" />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          )}
        </View>

        {/* Lock Schedule Button */}
        {selectedDates.length > 0 && (
          <View style={styles.lockSection}>
            <TouchableOpacity 
              style={[styles.lockButton, schedulingLesson && styles.lockButtonDisabled]} 
              onPress={handleLockSchedule}
              disabled={schedulingLesson}
            >
              {schedulingLesson ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Ionicons name="lock-closed" size={20} color="#fff" />
              )}
              <Text style={styles.lockButtonText}>
                {schedulingLesson ? 'Scheduling...' : `Lock Schedule (${selectedDates.length} classes)`}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>

      {/* Insufficient Credits Modal */}
      <Modal
        visible={showInsufficientCreditsModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowInsufficientCreditsModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalIcon}>
              <Ionicons name="warning" size={50} color="#f59e0b" />
            </View>
            <Text style={styles.modalTitle}>Insufficient Credits</Text>
            <Text style={styles.modalMessage}>
              You don't have enough credits to schedule more classes. 
              You have {selectedPackage?.remainingCredits || 0} credits remaining.
            </Text>
            <View style={styles.modalButtons}>
              <TouchableOpacity 
                style={styles.modalButtonSecondary}
                onPress={() => setShowInsufficientCreditsModal(false)}
              >
                <Text style={styles.modalButtonSecondaryText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity 
                style={styles.modalButtonPrimary}
                onPress={handleGetMoreCredits}
              >
                <Text style={styles.modalButtonPrimaryText}>Get More Credits</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Lock Confirmation Modal */}
      <Modal
        visible={showLockConfirmationModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowLockConfirmationModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalIcon}>
              <Ionicons name="checkmark-circle" size={50} color="#10b981" />
            </View>
            <Text style={styles.modalTitle}>Confirm Schedule</Text>
            <Text style={styles.modalMessage}>
              Are you sure you want to lock your schedule for {selectedDates.length} class(es)? 
              This will use {selectedDates.length} credits from your package.
            </Text>
            <View style={styles.modalButtons}>
              <TouchableOpacity 
                style={styles.modalButtonSecondary}
                onPress={() => setShowLockConfirmationModal(false)}
              >
                <Text style={styles.modalButtonSecondaryText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity 
                style={styles.modalButtonPrimary}
                onPress={confirmLockSchedule}
              >
                <Text style={styles.modalButtonPrimaryText}>Confirm</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Instruction Modal */}
      <Modal
        visible={showInstructionModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowInstructionModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalIcon}>
              <Ionicons name="calendar" size={50} color="#f59e0b" />
            </View>
            <Text style={styles.modalTitle}>Schedule Your Classes</Text>
            <Text style={styles.modalMessage}>
              Great! Now please select your preferred class dates from the calendar. Your package credits are ready to use!
            </Text>
            <View style={styles.modalButtons}>
              <TouchableOpacity 
                style={styles.modalButtonPrimary}
                onPress={() => setShowInstructionModal(false)}
              >
                <Text style={styles.modalButtonPrimaryText}>Got it!</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Tutorial Overlay */}
      {showTutorial && (
        <View style={styles.tutorialOverlay}>
          {/* Dark overlay */}
          <View style={styles.tutorialDarkOverlay} />
          
          {/* Transparent area for highlighted section */}
          {currentTutorialStep === 0 && (
            <View style={styles.tutorialTransparentArea} />
          )}
          
          {/* Highlighted area based on current step */}
          {currentTutorialStep === 0 && (
            <View style={styles.tutorialHighlight}>
              <View style={[styles.packageSelectorCard, styles.tutorialPackageSelector]}>
                <Text style={styles.packageSelectorTitle}>Select Package</Text>
                <Text style={styles.packageSelectorSubtitle}>Choose which person's package to use</Text>
                
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.packageSelector}>
                  {userPackages.map((pkg) => (
                    <TouchableOpacity
                      key={pkg.id}
                      style={[
                        styles.packageOption,
                        selectedPackage?.id === pkg.id && styles.packageOptionSelected
                      ]}
                      onPress={() => setSelectedPackage(pkg)}
                    >
                      <View style={styles.packageOptionHeader}>
                        <Ionicons 
                          name={pkg.type === 'lesson' ? 'person' : pkg.type === 'camp' ? 'tennisball' : 'people'} 
                          size={20} 
                          color={selectedPackage?.id === pkg.id ? '#fff' : '#3b82f6'} 
                        />
                        <Text style={[
                          styles.packageOptionName,
                          selectedPackage?.id === pkg.id && styles.packageOptionNameSelected
                        ]}>
                          {pkg.name}
                        </Text>
                      </View>
                      <Text style={[
                        styles.packageOptionAttendee,
                        selectedPackage?.id === pkg.id && styles.packageOptionAttendeeSelected
                      ]}>
                        {pkg.attendeeName}
                      </Text>
                      <View style={styles.packageOptionCredits}>
                        <Text style={[
                          styles.packageOptionCreditsText,
                          selectedPackage?.id === pkg.id && styles.packageOptionCreditsTextSelected
                        ]}>
                          {pkg.remainingCredits} credits left
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            </View>
          )}

          {/* Calendar highlight for step 1 */}
          {currentTutorialStep === 1 && (
            <View style={styles.tutorialHighlight}>
              <Animated.View 
                style={[
                  styles.calendarCard, 
                  styles.tutorialCalendar,
                  {
                    transform: [
                      { scale: calendarScaleAnimation },
                      { 
                        translateY: calendarAnimation.interpolate({
                          inputRange: [0, 1],
                          outputRange: [50, 0],
                        })
                      }
                    ],
                    opacity: calendarOpacityAnimation,
                  }
                ]}
              >
                <View style={styles.calendarHeader}>
                  <TouchableOpacity onPress={navigateToPreviousMonth} style={styles.monthButton}>
                    <Ionicons name="chevron-back" size={24} color="#3b82f6" />
                  </TouchableOpacity>
                  <Text style={styles.monthTitle}>{getMonthName(currentMonth)}</Text>
                  <TouchableOpacity onPress={navigateToNextMonth} style={styles.monthButton}>
                    <Ionicons name="chevron-forward" size={24} color="#3b82f6" />
                  </TouchableOpacity>
                </View>

                {/* Day headers */}
                <View style={styles.dayHeaders}>
                  {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
                    <Text key={day} style={styles.dayHeader}>{day}</Text>
                  ))}
                </View>

                {/* Calendar grid */}
                <View style={styles.calendarGrid}>
                  {days.map((day, index) => (
                    <TouchableOpacity
                      key={index}
                      style={[
                        styles.calendarDay,
                        day ? (isDateSelected(day) ? styles.selectedDay : null) : null,
                        day ? (isDateInPast(day) ? styles.pastDay : null) : null,
                      ]}
                      onPress={() => day && handleDatePress(day)}
                      disabled={!day || (day ? isDateInPast(day) : true)}
                    >
                      {day && (
                        <Text style={[
                          styles.dayText,
                          isDateSelected(day) ? styles.selectedDayText : null,
                          isDateInPast(day) ? styles.pastDayText : null,
                        ]}>
                          {day}
                        </Text>
                      )}
                    </TouchableOpacity>
                  ))}
                </View>
              </Animated.View>
            </View>
          )}

          {/* Tutorial tooltip */}
          {currentTutorialStep >= 0 && (
            <View style={currentTutorialStep === 1 ? styles.tutorialTooltipTop : styles.tutorialTooltip}>
              <Text style={styles.tutorialTooltipTitle}>
                {tutorialSteps[currentTutorialStep].title}
              </Text>
              <Text style={styles.tutorialTooltipDescription}>
                {tutorialSteps[currentTutorialStep].description}
              </Text>
              <View style={styles.tutorialTooltipButtons}>
                <TouchableOpacity 
                  style={styles.tutorialTooltipButtonSecondary}
                  onPress={skipTutorial}
                >
                  <Text style={styles.tutorialTooltipButtonSecondaryText}>Skip</Text>
                </TouchableOpacity>
                <TouchableOpacity 
                  style={styles.tutorialTooltipButtonPrimary}
                  onPress={nextTutorialStep}
                >
                  <Text style={styles.tutorialTooltipButtonPrimaryText}>
                    {currentTutorialStep === tutorialSteps.length - 1 ? 'Finish' : 'Next'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      )}


    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f9fafb',
  },
  header: {
    padding: 20,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#1f2937',
    marginBottom: 5,
  },
  headerSubtitle: {
    fontSize: 16,
    color: '#6b7280',
  },
  packageSelectorCard: {
    margin: 20,
    marginBottom: 10,
    padding: 20,
    backgroundColor: '#fff',
    borderRadius: 15,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 3.84,
    elevation: 5,
  },
  packageSelectorTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#1f2937',
    marginBottom: 5,
  },
  packageSelectorSubtitle: {
    fontSize: 14,
    color: '#6b7280',
    marginBottom: 15,
  },
  packageSelector: {
    flexGrow: 0,
  },
  packageOption: {
    backgroundColor: '#f9fafb',
    borderRadius: 12,
    padding: 15,
    marginRight: 12,
    minWidth: 160,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  packageOptionSelected: {
    backgroundColor: '#3b82f6',
    borderColor: '#3b82f6',
  },
  packageOptionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  packageOptionName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1f2937',
    marginLeft: 8,
    flex: 1,
  },
  packageOptionNameSelected: {
    color: '#fff',
  },
  packageOptionAttendee: {
    fontSize: 12,
    color: '#6b7280',
    marginBottom: 8,
  },
  packageOptionAttendeeSelected: {
    color: '#e5e7eb',
  },
  packageOptionCredits: {
    alignItems: 'flex-start',
  },
  packageOptionCreditsText: {
    fontSize: 11,
    color: '#10b981',
    fontWeight: '600',
  },
  packageOptionCreditsTextSelected: {
    color: '#fff',
  },
  packageCard: {
    margin: 20,
    padding: 20,
    backgroundColor: '#fff',
    borderRadius: 15,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 3.84,
    elevation: 5,
  },
  packageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 15,
  },
  packageInfo: {
    marginLeft: 10,
    flex: 1,
  },
  packageName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#1f2937',
  },
  packageAttendee: {
    fontSize: 14,
    color: '#6b7280',
    marginTop: 2,
  },
  creditsInfo: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 15,
  },
  creditItem: {
    alignItems: 'center',
  },
  creditLabel: {
    fontSize: 12,
    color: '#6b7280',
    marginBottom: 5,
  },
  creditValue: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#1f2937',
  },
  remainingCredits: {
    color: '#10b981',
  },
  expiryText: {
    fontSize: 14,
    color: '#6b7280',
    textAlign: 'center',
  },
  counterCard: {
    margin: 20,
    marginTop: 0,
    padding: 20,
    backgroundColor: '#fff',
    borderRadius: 15,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 3.84,
    elevation: 5,
  },
  counterTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#1f2937',
    marginBottom: 15,
  },
  counterInfo: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginBottom: 15,
  },
  counterValue: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#3b82f6',
    marginRight: 10,
  },
  counterLabel: {
    fontSize: 16,
    color: '#6b7280',
  },
  selectedDatesList: {
    borderTopWidth: 1,
    borderTopColor: '#e5e7eb',
    paddingTop: 15,
  },
  selectedDateItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
  },
  selectedDateText: {
    fontSize: 16,
    color: '#1f2937',
  },
  removeDateButton: {
    padding: 5,
  },
  calendarCard: {
    margin: 20,
    marginTop: 0,
    padding: 20,
    backgroundColor: '#fff',
    borderRadius: 15,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 3.84,
    elevation: 5,
  },
  calendarHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  monthButton: {
    padding: 10,
  },
  monthTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#1f2937',
  },
  dayHeaders: {
    flexDirection: 'row',
    marginBottom: 15,
  },
  dayHeader: {
    flex: 1,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '600',
    color: '#6b7280',
  },
  calendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  calendarDay: {
    width: (width - 80) / 7,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginVertical: 2,
  },
  dayText: {
    fontSize: 16,
    color: '#1f2937',
  },
  selectedDay: {
    backgroundColor: '#3b82f6',
    borderRadius: 20,
  },
  selectedDayText: {
    color: '#fff',
    fontWeight: 'bold',
  },
  pastDay: {
    opacity: 0.3,
  },
  pastDayText: {
    color: '#9ca3af',
  },
  scheduledDay: {
    backgroundColor: '#e0f2fe', // A light blue for scheduled days
    borderRadius: 20,
  },
  scheduledDayText: {
    color: '#3b82f6',
    fontWeight: 'bold',
  },
  lockSection: {
    margin: 20,
    marginTop: 0,
  },
  lockButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#10b981',
    paddingVertical: 15,
    paddingHorizontal: 30,
    borderRadius: 25,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 3.84,
    elevation: 5,
  },
  lockButtonDisabled: {
    backgroundColor: '#d1d5db',
    opacity: 0.7,
  },
  lockButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
    marginLeft: 10,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 30,
    margin: 20,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
    elevation: 5,
  },
  modalIcon: {
    marginBottom: 20,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#1f2937',
    marginBottom: 15,
    textAlign: 'center',
  },
  modalMessage: {
    fontSize: 16,
    color: '#6b7280',
    textAlign: 'center',
    lineHeight: 24,
    marginBottom: 25,
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 15,
  },
  modalButtonSecondary: {
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#d1d5db',
  },
  modalButtonSecondaryText: {
    color: '#6b7280',
    fontSize: 16,
    fontWeight: '600',
  },
  modalButtonPrimary: {
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 8,
    backgroundColor: '#3b82f6',
  },
  modalButtonPrimaryText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  // Tutorial styles
  headerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 5,
  },
  tutorialButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#f3f4f6',
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 10,
  },
  tutorialOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1000,
  },
  tutorialDarkOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
  },
  tutorialHighlight: {
    position: 'absolute',
    top: 0, // Start from the top of the overlay
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1001,
  },
  tutorialTransparentArea: {
    position: 'absolute',
    top: 120,
    left: 20,
    right: 20,
    height: 160,
    backgroundColor: 'transparent',
    borderRadius: 15,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 10,
  },
  tutorialPackageSelector: {
    position: 'absolute',
    top: 100,
    left: 0,
    right: 0,
    margin: 20,
    marginBottom: 10,
  },
  tutorialCalendar: {
    position: 'absolute',
    top: 340,
    left: 0,
    right: 0,
    margin: 20,
    marginTop: 0,
  },
  tutorialTooltip: {
    position: 'absolute',
    bottom: 100,
    left: 20,
    right: 20,
    backgroundColor: '#fff',
    borderRadius: 15,
    padding: 15,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 8,
    zIndex: 1002,
  },
  tutorialTooltipTop: {
    position: 'absolute',
    top: 50,
    left: 20,
    right: 20,
    backgroundColor: '#fff',
    borderRadius: 15,
    padding: 15,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 8,
    zIndex: 1002,
  },
  tutorialTooltipTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#1f2937',
    marginBottom: 10,
    textAlign: 'center',
  },
  tutorialTooltipDescription: {
    fontSize: 16,
    color: '#6b7280',
    lineHeight: 24,
    textAlign: 'center',
    marginBottom: 20,
  },
  tutorialTooltipButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 15,
  },
  tutorialTooltipButtonSecondary: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#d1d5db',
    alignItems: 'center',
  },
  tutorialTooltipButtonSecondaryText: {
    color: '#6b7280',
    fontSize: 16,
    fontWeight: '600',
  },
  tutorialTooltipButtonPrimary: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 8,
    backgroundColor: '#3b82f6',
    alignItems: 'center',
  },
  tutorialTooltipButtonPrimaryText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  noPackagesContainer: {
    alignItems: 'center',
    paddingVertical: 50,
    backgroundColor: '#f9fafb',
    borderRadius: 15,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 3.84,
    elevation: 5,
  },
  noPackagesTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#1f2937',
    marginTop: 20,
    marginBottom: 10,
  },
  noPackagesSubtitle: {
    fontSize: 16,
    color: '#6b7280',
    textAlign: 'center',
    marginBottom: 20,
    paddingHorizontal: 20,
  },
  getPackagesButton: {
    backgroundColor: '#3b82f6',
    paddingVertical: 12,
    paddingHorizontal: 30,
    borderRadius: 25,
  },
  getPackagesButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f9fafb',
  },
  loadingText: {
    marginTop: 10,
    color: '#6b7280',
  },
});

export default ScheduleScreen; 