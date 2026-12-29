package com.fcs.contextvoice;
import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.os.*;
import android.speech.*;
import android.speech.tts.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

public class VoiceService extends Service {
 static volatile boolean running=false; static volatile String lastState="音声停止中";
 private static volatile VoiceService active;
 static void lineArrival(){VoiceService s=active;if(s!=null)s.main.post(()->s.alert());}
 private final Handler main=new Handler(Looper.getMainLooper());
 private final ExecutorService worker=Executors.newSingleThreadExecutor();
 private SpeechRecognizer sr; private TextToSpeech tts;
 private volatile boolean stopped; private boolean testMode,useContext,ready, listening, busy, speaking, pendingLine, allowAlerts, sync;
 private long lastAlert; private int errors; private GasClient client;
 private String context,thread=UUID.randomUUID().toString(),title="音声会話";
 private JSONArray history=new JSONArray();
 private static final String CHANNEL="context_voice";
 @Override public IBinder onBind(Intent i){return null;}
 @Override public int onStartCommand(Intent i,int flags,int id){
   if(i!=null&&"stop".equals(i.getAction())){stopSelf();return START_NOT_STICKY;}
   if(running)return START_NOT_STICKY;
   if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){stopSelf();return START_NOT_STICKY;}
   NotificationManager nm=getSystemService(NotificationManager.class);nm.createNotificationChannel(new NotificationChannel(CHANNEL,"音声セッション",NotificationManager.IMPORTANCE_LOW));
   try{if(Build.VERSION.SDK_INT>=30)startForeground(1,notification("準備中"),ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);else startForeground(1,notification("準備中"));}catch(Exception e){stopSelf();return START_NOT_STICKY;}
   running=true;active=this;testMode=i!=null&&i.getBooleanExtra("test",false);
   try{
       JSONObject p=new JSONObject(i.getStringExtra("config"));
       allowAlerts=p.optBoolean("alerts",false);sync=p.optBoolean("record",false);
       client=new GasClient(p.getString("url"),p.getString("token"));
       context=p.optString("context","");useContext=p.optBoolean("useContext",true);thread=p.optString("threadId",thread);title=p.optString("threadTitle",title);
       JSONArray prior=p.optJSONArray("history");if(prior!=null)history=prior;while(history.length()>48)history.remove(0);
       if(Build.VERSION.SDK_INT>=31&&SpeechRecognizer.isOnDeviceRecognitionAvailable(this))sr=SpeechRecognizer.createOnDeviceSpeechRecognizer(this);
       else if(p.optBoolean("cloudSpeech",false)&&SpeechRecognizer.isRecognitionAvailable(this))sr=SpeechRecognizer.createSpeechRecognizer(this);
       else{fail("端末内音声認識が使えません。音声認識の設定を確認してください");return START_NOT_STICKY;}
   }catch(Exception e){fail("設定または音声認識を確認してください");return START_NOT_STICKY;}
   sr.setRecognitionListener(new Listener());
   tts=new TextToSpeech(this,code->main.post(()->{
      if(stopped)return;
      if(code!=TextToSpeech.SUCCESS||tts.setLanguage(Locale.JAPAN)<0){fail("日本語の読み上げ音声が利用できません");return;}
      tts.setOnUtteranceProgressListener(new UtteranceProgressListener(){public void onStart(String id){}public void onDone(String id){main.post(()->spoken());}public void onError(String id){main.post(()->spoken());}});
      ready=true;speak("音声セッションを開始したのだ。");
   }));
   return START_NOT_STICKY;
 }
 private Notification notification(String s){
   PendingIntent stop=PendingIntent.getService(this,1,new Intent(this,VoiceService.class).setAction("stop"),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
   PendingIntent open=PendingIntent.getActivity(this,2,new Intent(this,MainActivity.class),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
   return new Notification.Builder(this,CHANNEL).setSmallIcon(android.R.drawable.ic_btn_speak_now).setContentTitle("Context Chat Voice").setContentText(s).setContentIntent(open).setOngoing(true).addAction(new Notification.Action.Builder(null,"停止",stop).build()).setOnlyAlertOnce(true).build();
 }
 private void state(String s){lastState=s;if(!stopped)getSystemService(NotificationManager.class).notify(1,notification(s));}
 private void listen(){
   if(stopped||!ready||busy||speaking||listening)return;
   if(pendingLine){pendingLine=false;speak("LINEの通知が届いたのだ。");return;}
   try{Intent intent=new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM).putExtra(RecognizerIntent.EXTRA_LANGUAGE,"ja-JP").putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS,false).putExtra(RecognizerIntent.EXTRA_MAX_RESULTS,1).putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE,true);listening=true;state("聞き取り中 • 停止できます");sr.startListening(intent);}catch(Exception e){listening=false;fail("音声認識を開始できません");}
 }
 private void speak(String text){
   if(stopped)return;
   if(listening){listening=false;sr.cancel();}
   speaking=true;state("読み上げ中");
   String shortText=text.length()>3800?text.substring(0,3800)+"。続きは省略したのだ。":text;
   if(tts.speak(shortText,TextToSpeech.QUEUE_FLUSH,null,UUID.randomUUID().toString())==TextToSpeech.ERROR)spoken();
 }
 private void spoken(){if(stopped)return;speaking=false;main.postDelayed(this::listen,400);}
 private void alert(){if(stopped||!allowAlerts||!ready||SystemClock.elapsedRealtime()-lastAlert<2500)return;lastAlert=SystemClock.elapsedRealtime();pendingLine=true;if(!speaking&&!busy){if(listening){listening=false;sr.cancel();}main.postDelayed(this::listen,250);}}
 private void fail(String s){if(stopped)return;lastState=s;android.widget.Toast.makeText(this,s,android.widget.Toast.LENGTH_LONG).show();stopSelf();}
 private void turn(String q){
   if(stopped||busy||speaking)return;
   if(q.replace("。","").matches("(?i)(会話を停止|音声を停止|音声終了|ストップ)")){stopSelf();return;}
   errors=0;if(testMode){speak("聞き取れたのだ。"+q);return;}busy=true;state("AIが回答中");
   worker.execute(()->{
    try{
      String userId="usr_"+UUID.randomUUID().toString();
      if(sync)PendingVoice.add(this,client.url,client.token,GasClient.log(thread,userId,"user",q,"").put("threadTitle",title));
      JSONObject res=client.reply(thread,title,q,history,context,userId,useContext);
      if(!"gemini".equals(res.optString("provider")))throw new Exception("provider mismatch");
      JSONObject a=res.getJSONObject("assistantMessage");String answer=a.getString("text");if(answer.trim().isEmpty())throw new Exception("empty");
      if(stopped)return;
      history.put(new JSONObject().put("role","user").put("text",q));history.put(new JSONObject().put("role","model").put("text",answer));while(history.length()>48)history.remove(0);
      boolean logFailed=false;
      if(sync){try{PendingVoice.add(this,client.url,client.token,GasClient.log(thread,a.optString("id","asst_"+UUID.randomUUID().toString()),"model",answer,a.optString("model","")).put("threadTitle",title));}catch(Exception e){logFailed=true;}}
      final boolean syncFailed=logFailed;
      main.post(()->{if(stopped)return;busy=false;speak(answer+(syncFailed?"。なお、回答の履歴保存に失敗したのだ。":""));});
    }catch(Exception e){main.post(()->{if(stopped)return;busy=false;speak("回答の取得に失敗したのだ。接続を確認して、もう一度話してね。");});}
   });
 }
 private class Listener implements RecognitionListener{
   public void onReadyForSpeech(Bundle b){} public void onBeginningOfSpeech(){} public void onRmsChanged(float f){} public void onBufferReceived(byte[] b){} public void onEndOfSpeech(){}
   public void onError(int e){boolean was=listening;listening=false;if(stopped||speaking||busy||!was)return; if(e==SpeechRecognizer.ERROR_NO_MATCH||e==SpeechRecognizer.ERROR_SPEECH_TIMEOUT){errors=0;main.postDelayed(VoiceService.this::listen,700);}else if(++errors<=3)main.postDelayed(VoiceService.this::listen,1200L*errors);else fail("音声認識が継続できませんでした。アプリから再開してください");}
   public void onResults(Bundle b){boolean was=listening;listening=false;if(!was||stopped||speaking||busy)return;ArrayList<String> words=b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);if(words!=null&&!words.isEmpty()&&!words.get(0).trim().isEmpty())turn(words.get(0));else main.postDelayed(VoiceService.this::listen,700);}
   public void onPartialResults(Bundle b){}public void onEvent(int t,Bundle b){}
 }
 @Override public void onDestroy(){stopped=true;running=false;if(!lastState.contains("確認")&&!lastState.contains("できません"))lastState="音声停止中";if(active==this)active=null;main.removeCallbacksAndMessages(null);if(sr!=null){sr.cancel();sr.destroy();}if(tts!=null){tts.stop();tts.shutdown();}worker.shutdownNow();stopForeground(STOP_FOREGROUND_REMOVE);super.onDestroy();}
}
