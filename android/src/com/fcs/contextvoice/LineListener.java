package com.fcs.contextvoice;
import android.service.notification.*;
public class LineListener extends NotificationListenerService {
 @Override public void onNotificationPosted(StatusBarNotification n){
   if(n!=null && "jp.naver.line.android".equals(n.getPackageName()) && !n.isOngoing() && (n.getNotification().flags & android.app.Notification.FLAG_GROUP_SUMMARY)==0)VoiceService.lineArrival();
 }
}
