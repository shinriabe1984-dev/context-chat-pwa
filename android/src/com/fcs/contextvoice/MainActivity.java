package com.fcs.contextvoice;
import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.webkit.*;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

public class MainActivity extends Activity{
 static final String PREF="voice_config";
 static final String WEB="https://shinriabe1984-dev.github.io/context-chat-pwa/";
 private WebView web;private String config,exportText;private ValueCallback<Uri[]> fileCallback;
 @Override public void onCreate(Bundle b){
   super.onCreate(b);web=new WebView(this);setContentView(web);
   WebSettings s=web.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(true);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);s.setJavaScriptCanOpenWindowsAutomatically(true);
   web.addJavascriptInterface(new Bridge(),"ContextNative");
   web.setWebViewClient(new WebViewClient(){
     @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest req){
       if(!req.isForMainFrame())return false;
       if(ownPage(req.getUrl()))return false;
       try{String scheme=req.getUrl().getScheme();if("https".equals(scheme)||"http".equals(scheme))startActivity(new Intent(Intent.ACTION_VIEW,req.getUrl()));}catch(Exception ignored){}
       return true;
     }
     @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest req){
       if(!"GET".equals(req.getMethod())||!ownPage(req.getUrl()))return null;
       String path=req.getUrl().getPath().substring("/context-chat-pwa/".length());
       if(path.isEmpty())path="index.html";
       if(!path.matches("[A-Za-z0-9_/.-]+")||path.contains(".."))return new WebResourceResponse("text/plain","UTF-8",new ByteArrayInputStream(new byte[0]));
       try{String mime=path.endsWith(".js")?"application/javascript":path.endsWith(".css")?"text/css":path.endsWith(".html")?"text/html":path.endsWith(".png")?"image/png":path.endsWith(".json")?"application/json":"text/plain";
         WebResourceResponse res=new WebResourceResponse(mime,mime.equals("image/png")?null:"UTF-8",getAssets().open("web/"+path));
         if(path.endsWith(".html")) {Map<String,String> headers=new HashMap<>(); headers.put("Content-Security-Policy","script-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'none'");res.setResponseHeaders(headers);}
         return res;
       }catch(IOException e){return new WebResourceResponse("text/plain","UTF-8",new ByteArrayInputStream(new byte[0]));}
     }
   });
   web.setWebChromeClient(new WebChromeClient(){
     @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> cb,FileChooserParams params){
       if(fileCallback!=null)fileCallback.onReceiveValue(null);fileCallback=cb;
       Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE);startActivityForResult(i,41);return true;
     }
   });
   web.loadUrl(WEB);
 }
 static boolean ownPage(Uri u){return "https".equals(u.getScheme())&&"shinriabe1984-dev.github.io".equals(u.getHost())&&u.getPort()==-1&&u.getUserInfo()==null&&u.getPath()!=null&&u.getPath().startsWith("/context-chat-pwa/");}
 private class Bridge {
   @JavascriptInterface public String previousConfig(){try{SharedPreferences p=getSharedPreferences(PREF,MODE_PRIVATE);return new JSONObject().put("url",p.getString("url","")).put("token",p.getString("token","")).toString();}catch(Exception e){return "{}";}}
   @JavascriptInterface public boolean isRunning(){return VoiceService.running;}
   @JavascriptInterface public String state(){return VoiceService.lastState;}
   @JavascriptInterface public void start(String data){runOnUiThread(()->{
     try{JSONObject j=new JSONObject(data);if(!GasClient.validUrl(j.getString("url"))||j.getString("token").isEmpty()||data.length()>300000||VoiceService.running)return;
       config=data;if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},1);return;}
       checkNotification();
     }catch(Exception e){VoiceService.lastState="GAS設定を確認してください";}
   });}
   @JavascriptInterface public void stop(){runOnUiThread(()->{config=null;stopService(new Intent(MainActivity.this,VoiceService.class));});}
   @JavascriptInterface public void notificationSettings(){runOnUiThread(()->startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)));}
   @JavascriptInterface public String pending(String u,String t){try{return PendingVoice.get(MainActivity.this,u,t).toString();}catch(Exception e){return "[]";}}
   @JavascriptInterface public void ack(String u,String t,String ids){try{PendingVoice.ack(MainActivity.this,u,t,new JSONArray(ids));}catch(Exception ignored){}}
   @JavascriptInterface public void saveFile(String name,String text){runOnUiThread(()->{if(text.length()>20_000_000||!name.matches("[a-zA-Z0-9_.-]{1,100}"))return;exportText=text;Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(name.endsWith(".json")?"application/json":"text/plain").putExtra(Intent.EXTRA_TITLE,name);startActivityForResult(i,42);});}
 }
 private void checkNotification(){if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},2);return;}begin();}
 private void begin(){if(config==null)return;try{startForegroundService(new Intent(this,VoiceService.class).putExtra("config",config));VoiceService.lastState="音声開始の準備中";}catch(Exception e){VoiceService.lastState="アプリの前面で音声を開始してください";}finally{config=null;}}
 @Override public void onRequestPermissionsResult(int r,String[] p,int[] g){super.onRequestPermissionsResult(r,p,g);if(g.length>0&&g[0]==PackageManager.PERMISSION_GRANTED){if(r==1)checkNotification();else if(r==2)begin();}else{config=null;VoiceService.lastState="音声にはマイクと通知の許可が必要です";}}
 @Override protected void onActivityResult(int r,int code,Intent data){super.onActivityResult(r,code,data);
   if(r==41&&fileCallback!=null){fileCallback.onReceiveValue(code==RESULT_OK&&data!=null&&data.getData()!=null?new Uri[]{data.getData()}:null);fileCallback=null;}
   if(r==42){String x=exportText;exportText=null;if(code==RESULT_OK&&data!=null&&data.getData()!=null&&x!=null)try(OutputStream out=getContentResolver().openOutputStream(data.getData())){out.write(x.getBytes(StandardCharsets.UTF_8));}catch(Exception ignored){}}
 }
 @Override public void onBackPressed(){if(web.canGoBack())web.goBack();else super.onBackPressed();}
}
