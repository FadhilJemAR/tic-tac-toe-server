import express from "express";
import { createServer } from "node:http";
import { Server } from "socket.io";
const app = express();
const server = createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
  },
  connectionStateRecovery:{
    maxDisconnectionDuration:60000
  }
});

const winnerLines = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 8],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 8],
];



let rooms = {};
let clients = {};
let abandonedRoom = {};
let disconnectTimer = {};
let disconnectedClient = {};

const getEnemyIdByRoomAndUserId = (roomId,userId)=>{
    if(rooms[roomId]){
      if(rooms[roomId].firstPlayer.userId === userId){
        return rooms[roomId].secondPlayer.userId; 
      }else if(rooms[roomId].secondPlayer.userId === userId){
      return rooms[roomId].firstPlayer.userId; 
      }
     }
     return '';
}

const getRoomIdByUserId = (userId)=>{
  if(userId){
    return clients[userId].roomId
  }else{
    return ''
  }
}

const checkBoard = (board)=>{
     for(const [index,winnerLine] of winnerLines.entries()){
       const [a,b,c] = winnerLine;

       if(board[a] && board[a] === board[b] && board[a] === board[c]){
          return {win:true,message:'Selamat anda memenangkan tic-tac-toe'}
       }else{
         if(index + 1 === winnerLines.length){
           //jika loop akhir maka return 
           return {win:null,message:'Permainan belum selesai '}
         }
       }

     }
   }

const getEnemyIdBySimbol = (symbol,room)=>{
   if(symbol === "X"){
      room.secondPlayer = {...room.secondPlayer,isTurn:true};
      room.firstPlayer = {...room.firstPlayer,isTurn:false};
      //jika symbol kita x berarti musuh kita adalah player kedua
      return room.secondPlayer.userId;
    }else if(symbol === "O"){
      room.secondPlayer = {...room.secondPlayer,isTurn:false};
      room.firstPlayer = {...room.firstPlayer,isTurn:true};
      //jika symbol kita o berarti musuh kita adalah player pertama
      return room.firstPlayer.userId;
    }
}    

//fungsi untuk mendapatkan id lawan kita 
app.get("/", (req, res) => {
  res.send("<h1>Hello world</h1>");
});



io.on('connection',(socket)=>{
  const userId = socket.handshake.auth.userId;
  
  if(disconnectTimer[userId]){
    //penanganan ketika client atau user klik refresh halaman
    clearTimeout(disconnectTimer[userId]);
    delete disconnectTimer[userId];
  }

  socket.on('join-room',(roomId)=>{
    socket.join([roomId,userId]);
    if(disconnectedClient[userId]){
      if(disconnectedClient[userId].roomId === roomId){
        // blok ini dieksekusi jika client sebelumnya pernah memasuki room dan keluar dari permainan
        delete disconnectedClient[userId];
        const enemyId = getEnemyIdByRoomAndUserId(roomId,userId);
        socket.emit('joined-room',{message:'Berhasil memasuki room',roomId,success:true});
        io.to(enemyId).emit('try-reconnect',{message:'Lawan berhasil terhung lagi',stop:false});
      }
    }else{

      if(!rooms[roomId]){
         //jika room belum ada;
         rooms[roomId] = {
          roomId,
          firstPlayer:null,
          secondPlayer:null,
          board:['','','','','','','','',''],
          playerCount:0,
         }
      }
    
      //tambahkan client dengan properti roomId ke object clients 
      if(!clients[userId]){
         //jika user belum ada;
          clients[userId]= {
          roomId,
         }
      }
      
      const room = rooms[roomId];
      const playerCount = room.playerCount;
      if( playerCount < 2){
        const isTurn = playerCount === 0?true:false;
        const symbol = playerCount === 0?"X":"O";
        
        const newPlayer = {userId,isTurn,symbol,online:true,connectionTimeOut:null};
        //simpan data player ke room sesuai nomor urutnya
        playerCount === 0?room.firstPlayer = newPlayer:room.secondPlayer = newPlayer;
        room.playerCount += 1;
        console.log(socket.rooms)
        console.log(rooms);
        socket.emit('joined-room',{message:'Berhasil memasuki room',roomId,success:true});
      }else{
        socket.emit('joined-room',{message:'Room penuh silahkan cari room lain',roomId,success:false})
      }

    }  


  });

  socket.on('getInitState',(roomId)=>{
    const room = rooms[roomId];
    socket.join([userId,roomId]);
    //cek apakah socket merupakan player pertama
    const isFirstPlayer = room.firstPlayer.userId === userId;
    if(isFirstPlayer){
      //emit ke player pertama dan beri datanya
      const data = {
        ...room.firstPlayer,
        board:room.board
      }
      socket.emit('getInitState',data);
    }else {
      //jika bukan player pertama maka emit ke player kedua dan beri datanya
       const data = {
        ...room.secondPlayer,
        board:room.board
      }
      console.log(data)
      socket.emit('getInitState',data);
    }

  });

  socket.on('board',(data)=>{
    const {roomId,board,symbol} = data;
    io.to(roomId).emit('board',board);
    const room = rooms[roomId];
    room.board = board;

    const checkIsWin = checkBoard(board);

    const enemyId = getEnemyIdBySimbol(symbol,room);

    if(checkIsWin.win == null){
      //tidak terjadi apa apa
    }else{
      //emit ke lawan
      io.to(enemyId).emit('result',{win:false,message:'Anda kalah'})

      //emit ke kita / socket sendiri
      socket.emit('result',checkIsWin)
    }
    console.log(rooms)
  });

  socket.on('turn',(data)=>{
    const {roomId,symbol} = data;
    const room = rooms[roomId];
     
  
    //perbarui data di rooms
    if(symbol === "X"){
      room.secondPlayer = {...room.secondPlayer,isTurn:true};
      room.firstPlayer = {...room.firstPlayer,isTurn:false};
    }else if(symbol === "O"){
      room.secondPlayer = {...room.secondPlayer,isTurn:false};
      room.firstPlayer = {...room.firstPlayer,isTurn:true};
    }

    const enemyId = getEnemyIdBySimbol(symbol,room);

    //ubah bukan menjadi giliran kita lagi
    socket.emit('turn',false);
    //ubah menjadi giliran musuh
    io.to(enemyId).emit('turn',true)
    console.log(rooms)
  });

  socket.on('exit-room',(data)=>{
    const {roomId,symbol} = data
   
    if(!abandonedRoom[roomId]){
      abandonedRoom[roomId] = {
        firstPlayerLeave:false,
        secondPlayerLeave:false,
      }
    }


    if(symbol === "X"){
      abandonedRoom[roomId].firstPlayerLeave = true
    }else if(symbol === "O"){
      abandonedRoom[roomId].secondPlayerLeave = true
    }
  
    if(abandonedRoom[roomId].firstPlayerLeave && abandonedRoom[roomId].secondPlayerLeave){
      //jika kedua player sudah keluar dari permainan hapus room 
      delete abandonedRoom[roomId];
      delete rooms[roomId];
    }

   
  });
  
  socket.on('disconnect',()=>{
    console.log(`client ${userId} terputus`);
    const roomId = getRoomIdByUserId(userId);
    console.log({roomId})
    if(roomId){
      //jika roomId ada artinya user sedang berada didalam room tapi terputus dengan koneksi
      //masukkan client ke daftar disconnectedClient;
       const enemyId = getEnemyIdByRoomAndUserId(roomId,userId);
       console.log(enemyId);
      
      disconnectTimer[userId] = setTimeout(()=>{
        //jika terputusnya lebih dari 2 detik maka nyatakan meninggalkan permainan
        console.log(`Client ${userId} keluar dari permainan`);
        //masukkan kedaftar client yang terputus karena meninggalkan permainan
        disconnectedClient[userId] = {
          roomId,
        }
        io.to(enemyId).emit('try-reconnect',{message:'Lawan anda meninggalkan permainan, menunggu menyambungkan ulang',stop:true});
      },2000);
     
      
    }else{
      //tidak perlu memasukkan daftar disconneted 
            
    }
    
    }
    
    
 )


  io.on('disconnect',()=>{
    console.log('server terputus');
  })
})



server.listen(3000, () => {
  console.log("server running at http://localhost:3000");
});
