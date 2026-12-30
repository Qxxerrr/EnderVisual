package git.artdeell.mojo.game;

import android.os.Handler;
import android.os.Looper;
import android.view.MotionEvent;

import git.artdeell.mojo.CallbackBridge;
import git.artdeell.mojo.input.mouse.LeftClickGesture;
import git.artdeell.mojo.input.mouse.RightClickGesture;
import git.artdeell.mojo.prefs.LauncherPreferences;

public class InGameEventProcessor extends TouchEventProcessor {
    private final Handler mGestureHandler = new Handler(Looper.getMainLooper());
    private final double mSensitivity;
    private boolean mEventTransitioned = true;
    // EnderVisual: короткий дотик без руху мод отримує як натискання на HUD
    private static final int HUD_TAP_SIGN = 5000;
    private final GameView mView;
    private float mTapX, mTapY;
    private boolean mTapValid;
    private final LeftClickGesture mLeftClickGesture = new LeftClickGesture(mGestureHandler);
    private final RightClickGesture mRightClickGesture = new RightClickGesture(mGestureHandler);

    public InGameEventProcessor(GameView hostView, double sensitivity) {
        super(hostView);
        mView = hostView;
        mSensitivity = sensitivity;
    }

    @Override
    public boolean processTouchEvent(MotionEvent motionEvent) {
        switch (motionEvent.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                mTapX = motionEvent.getX();
                mTapY = motionEvent.getY();
                mTapValid = true;
                mTracker.startTracking(motionEvent);
                if(LauncherPreferences.PREF_DISABLE_GESTURES) break;
                mEventTransitioned = false;
                checkGestures();
                break;
            case MotionEvent.ACTION_MOVE:
                mTracker.trackEvent(motionEvent);
                float[] motionVector = mTracker.getMotionVector();
                float deltaX = (float) (motionVector[0] * mSensitivity);
                float deltaY = (float) (motionVector[1] * mSensitivity);
                mLeftClickGesture.setMotion(deltaX, deltaY);
                mRightClickGesture.setMotion(deltaX, deltaY);
                applyMoveVector(deltaX, deltaY);
                if(LauncherPreferences.PREF_DISABLE_GESTURES) break;
                checkGestures();
                break;
            case MotionEvent.ACTION_UP:
                sendHudTap(motionEvent);
            case MotionEvent.ACTION_CANCEL:
                mTracker.cancelTracking();
                cancelGestures(false);
        }
        return true;
    }

    @Override
    public void prepareForSwitching() {
        super.prepareForSwitching();
        cancelGestures(true);
    }

    private void sendHudTap(MotionEvent event) {
        float slop = mView.getResources().getDisplayMetrics().density * 10;
        boolean tap = mTapValid && event.getEventTime() - event.getDownTime() < 300
                && Math.abs(event.getX() - mTapX) < slop && Math.abs(event.getY() - mTapY) < slop;
        mTapValid = false;
        if(!tap || mView.getWidth() == 0 || mView.getHeight() == 0) return;
        int x = Math.round(mTapX * 1000 / mView.getWidth()), y = Math.round(mTapY * 1000 / mView.getHeight());
        CallbackBridge.sendScroll(HUD_TAP_SIGN + Math.max(0, Math.min(1000, x)), Math.max(0, Math.min(1000, y)));
    }

    private void checkGestures() {
        if(LauncherPreferences.PREF_HOLD_BREAK) mLeftClickGesture.inputEvent();
        // Only register right click events if it's a fresh event stream, not one after a transition.
        // This is done to avoid problems when people hold the button for just a bit too long after
        // exiting a menu for example.
        if(LauncherPreferences.PREF_TAP_PLACE && !mEventTransitioned) mRightClickGesture.inputEvent();
    }

    private void cancelGestures(boolean isSwitching) {
        mEventTransitioned = true;
        mLeftClickGesture.cancel(isSwitching);
        mRightClickGesture.cancel(isSwitching);
    }
}
